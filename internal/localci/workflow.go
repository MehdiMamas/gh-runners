// Package localci runs a repository's GitHub Actions ci.yml jobs natively on
// this machine, without registering a runner, and can report the results
// back to the pull request.
package localci

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

// WorkflowPath is the one workflow the local CI understands.
const WorkflowPath = ".github/workflows/ci.yml"

// Workflow is a parsed ci.yml. Order keeps the file's job order.
type Workflow struct {
	Jobs  map[string]*Job
	Order []string
}

// Job is one job of the workflow.
type Job struct {
	Name  string
	Needs []string
	// NeedTools are the tools named by the job env GH_RUNNERS_NEEDS.
	NeedTools []string
	If        string
	RunsOn    string
	WorkDir   string // defaults.run.working-directory
	Env       map[string]string
	Outputs   map[string]string
	Steps     []Step
	// Timeout is timeout-minutes; 0 means unset (DefaultJobTimeout applies).
	Timeout time.Duration
	// Raw is the job's YAML text, used to spot secrets and aggregate jobs.
	Raw string
}

// Step is one step of a job.
type Step struct {
	ID      string
	Name    string
	If      string
	Uses    string
	Run     string
	With    map[string]string
	Env     map[string]string
	WorkDir string
	Timeout time.Duration // timeout-minutes; 0 means unset
}

// minutesOf reads a timeout-minutes value. An expression or anything that
// is not a positive number counts as unset.
func minutesOf(n yaml.Node) time.Duration {
	f, err := strconv.ParseFloat(n.Value, 64)
	if n.Kind != yaml.ScalarNode || err != nil || f <= 0 {
		return 0
	}
	return time.Duration(f * float64(minuteUnit))
}

type rawJob struct {
	Timeout  yaml.Node  `yaml:"timeout-minutes"`
	Needs    stringList `yaml:"needs"`
	If       string     `yaml:"if"`
	RunsOn   yaml.Node  `yaml:"runs-on"`
	Defaults struct {
		Run struct {
			WorkDir string `yaml:"working-directory"`
		} `yaml:"run"`
	} `yaml:"defaults"`
	Env     map[string]string `yaml:"env"`
	Outputs map[string]string `yaml:"outputs"`
	Steps   []struct {
		ID      string            `yaml:"id"`
		Name    string            `yaml:"name"`
		If      string            `yaml:"if"`
		Uses    string            `yaml:"uses"`
		Run     string            `yaml:"run"`
		With    map[string]string `yaml:"with"`
		Env     map[string]string `yaml:"env"`
		WorkDir string            `yaml:"working-directory"`
		Timeout yaml.Node         `yaml:"timeout-minutes"`
	} `yaml:"steps"`
}

// stringList reads a YAML scalar or a list as a list of strings.
type stringList []string

func (s *stringList) UnmarshalYAML(n *yaml.Node) error {
	if n.Kind == yaml.ScalarNode {
		*s = []string{n.Value}
		return nil
	}
	var l []string
	if err := n.Decode(&l); err != nil {
		return err
	}
	*s = l
	return nil
}

// jobIDRe is GitHub's own rule for job ids. It matters here because the id
// names the job's folder and log file.
var jobIDRe = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_-]*$`)

// ParseWorkflow parses ci.yml.
func ParseWorkflow(data []byte) (*Workflow, error) {
	var doc struct {
		Jobs yaml.Node `yaml:"jobs"`
	}
	if err := yaml.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("parse %s: %w", WorkflowPath, err)
	}
	if doc.Jobs.Kind != yaml.MappingNode {
		return nil, fmt.Errorf("%s has no jobs", WorkflowPath)
	}
	w := &Workflow{Jobs: map[string]*Job{}}
	for i := 0; i+1 < len(doc.Jobs.Content); i += 2 {
		name, node := doc.Jobs.Content[i].Value, doc.Jobs.Content[i+1]
		if !jobIDRe.MatchString(name) {
			return nil, fmt.Errorf("job %q: a job id starts with a letter or _ and holds only letters, digits, - and _", name)
		}
		var rj rawJob
		if err := node.Decode(&rj); err != nil {
			return nil, fmt.Errorf("job %s: %w", name, err)
		}
		needTools, err := parseNeedTools(rj.Env["GH_RUNNERS_NEEDS"])
		if err != nil {
			return nil, fmt.Errorf("job %s: GH_RUNNERS_NEEDS: %w", name, err)
		}
		raw, _ := yaml.Marshal(node)
		j := &Job{
			Name: name, Needs: rj.Needs, If: rj.If, WorkDir: rj.Defaults.Run.WorkDir,
			NeedTools: needTools, Env: rj.Env, Outputs: rj.Outputs, Raw: string(raw), Timeout: minutesOf(rj.Timeout),
		}
		if rj.RunsOn.Kind == yaml.ScalarNode {
			j.RunsOn = rj.RunsOn.Value
		} else if rj.RunsOn.Kind == yaml.SequenceNode && len(rj.RunsOn.Content) > 0 {
			j.RunsOn = rj.RunsOn.Content[0].Value
		}
		for _, s := range rj.Steps {
			j.Steps = append(j.Steps, Step{ID: s.ID, Name: s.Name, If: s.If, Uses: s.Uses, Run: s.Run, With: s.With, Env: s.Env, WorkDir: s.WorkDir, Timeout: minutesOf(s.Timeout)})
		}
		w.Jobs[name] = j
		w.Order = append(w.Order, name)
	}
	return w, nil
}

// NeedsSecrets reports whether the job reads any secret.
func (j *Job) NeedsSecrets() bool { return strings.Contains(j.Raw, "secrets.") }

// NeedsJava reports whether the job sets up Java, which here means it starts
// the Firebase emulators on their fixed ports.
func (j *Job) NeedsJava() bool {
	for _, s := range j.Steps {
		if strings.HasPrefix(s.Uses, "actions/setup-java") {
			return true
		}
	}
	return false
}

// NeedsEmulator reports whether the job starts the Firebase emulators: it sets
// up Java, or a step runs the firebase CLI's emulators (for example
// `firebase emulators:exec` inside an npm script's own step).
func (j *Job) NeedsEmulator() bool {
	if j.NeedsJava() {
		return true
	}
	for _, s := range j.Steps {
		if strings.Contains(s.Run, "emulators:") || strings.Contains(s.Run, "firebase emulators") {
			return true
		}
	}
	return false
}

// serverMarkers are the texts that show a job starts local servers on fixed
// ports (matched case-insensitively against the job name and each step's run
// and uses). One list, so a new tool is one more line.
var serverMarkers = []string{"e2e", "playwright", "webserver", "wrangler", "vite", "start-server-and-test", "emulators:", "firebase emulators", "npm run dev", "npm start", "npm run serve", "npx serve"}

// StartsServers reports whether the job starts local servers (or emulators)
// whose ports another run on the same machine could hold. Such jobs take the
// machine-wide lock; lint and unit-test jobs do not.
func (j *Job) StartsServers() bool {
	if j.NeedsEmulator() {
		return true
	}
	hay := []string{j.Name}
	for _, s := range j.Steps {
		hay = append(hay, s.Name, s.Run, s.Uses)
	}
	for _, h := range hay {
		h = strings.ToLower(h)
		for _, m := range serverMarkers {
			if strings.Contains(h, m) {
				return true
			}
		}
	}
	return false
}

// IsAggregate reports whether the job only summarizes its needs (it reads
// needs.*.result); the local CI computes it instead of running its script.
func (j *Job) IsAggregate() bool { return strings.Contains(j.Raw, "needs.*.result") }

// PathFilters returns the dorny/paths-filter filters of the job, if it has that step.
func (j *Job) PathFilters() (map[string][]string, string, bool) {
	for _, s := range j.Steps {
		if strings.HasPrefix(s.Uses, "dorny/paths-filter") {
			f := map[string][]string{}
			if err := yaml.Unmarshal([]byte(s.With["filters"]), &f); err != nil {
				return nil, "", false
			}
			return f, s.ID, true
		}
	}
	return nil, "", false
}

// parseNeedTools reads GH_RUNNERS_NEEDS: tool names separated by spaces or
// commas. An unknown name is an error so a typo cannot run a job on a
// machine without the tool.
func parseNeedTools(v string) ([]string, error) {
	var out []string
	for _, n := range strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == ' ' || r == '\t' || r == '\n' }) {
		if !slices.Contains(ToolNames, n) {
			return nil, fmt.Errorf("unknown tool %q (allowed: %s)", n, strings.Join(ToolNames, ", "))
		}
		out = append(out, n)
	}
	return out, nil
}
