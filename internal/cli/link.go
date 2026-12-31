package cli

import (
	"errors"
	"fmt"

	"github.com/spf13/cobra"

	"github.com/MehdiMamas/gh-runners/internal/control"
	"github.com/MehdiMamas/gh-runners/internal/fleet"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

func newLinkCmd() *cobra.Command {
	var mayControl bool
	cmd := &cobra.Command{
		Use:       "link [on|off]",
		Short:     "Link this computer with your other ones on the same GitHub account",
		ValidArgs: []string{"on", "off"},
		Long: `Linked computers see each other's runners. Each one keeps a small file about
itself (name, system, version, addresses) in gh-runners-machines, a private
repository on your GitHub account that gh-runners creates the first time.

With --control your other computers may also start, stop, add and remove
runners here. "off" takes this computer out of the list again. Without an
argument this shows the setting.`,
		Args: cobra.MatchAll(cobra.MaximumNArgs(1), cobra.OnlyValidArgs),
		RunE: func(cmd *cobra.Command, args []string) error {
			cfg, err := store.LoadConfig()
			if err != nil {
				return err
			}
			was, _ := cfg.Linked()
			if len(args) == 0 {
				if cmd.Flags().Changed("control") {
					return errors.New("--control goes with on: gh-runners link on --control")
				}
				fmt.Println(linkText(was, cfg.AllowControlOn()))
				return nil
			}
			on := args[0] == "on"
			cfg.LinkMachines = &on
			// A computer that is linked already keeps its answer about control
			// unless the flag is given.
			if on && (!was || cmd.Flags().Changed("control")) {
				cfg.AllowControl = &mayControl
			}
			if err := store.SaveConfig(cfg); err != nil {
				return err
			}
			if control.Reload() != nil && was && !on {
				// No daemon to take this computer out of the list.
				if err := (&fleet.Directory{Dir: store.FleetDir(), Client: client}).Unpublish(ctx(cmd)); err != nil {
					return fmt.Errorf("unlinked, but still in your list of machines: %w", err)
				}
			}
			fmt.Println(linkText(on, cfg.AllowControlOn()))
			return nil
		},
	}
	cmd.Flags().BoolVar(&mayControl, "control", false, "let your other computers start, stop, add and remove runners here")
	return cmd
}

func linkText(on, control bool) string {
	switch {
	case !on:
		return "Not linked. `gh-runners link on` links this computer with your other ones."
	case control:
		return "Linked. Your other computers can control the runners here."
	}
	return "Linked. Your other computers can see this one, not control it."
}

// hintLink tells a new sign-in about linking, unless someone decided already.
func hintLink() {
	if cfg, err := store.LoadConfig(); err == nil {
		if _, decided := cfg.Linked(); !decided {
			fmt.Println("To see and control your computers from each other: gh-runners link on --control")
		}
	}
}
