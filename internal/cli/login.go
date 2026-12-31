package cli

import (
	"fmt"
	"os"
	"strings"

	"github.com/spf13/cobra"

	"github.com/MehdiMamas/gh-runners/internal/github"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

func newLoginCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "login",
		Short: "Save a personal access token, for machines without the GitHub CLI",
		Long: `gh-runners uses, in order: $GH_RUNNERS_TOKEN, $GH_TOKEN, $GITHUB_TOKEN,
the token saved here (or by signing in from the dashboard), then the GitHub
CLI's token (gh auth token).

Create a classic token with the "repo" scope (add "admin:org" for org runners)
at https://github.com/settings/tokens/new?scopes=repo&description=gh-runners`,
		RunE: func(cmd *cobra.Command, args []string) error {
			token, err := promptSecret("Paste a GitHub token (repo scope): ")
			if err != nil {
				return err
			}
			token = strings.TrimSpace(token)
			me, _, err := github.New(token).Me(ctx(cmd))
			if err != nil {
				return err
			}
			if err := os.MkdirAll(store.Home(), 0o700); err != nil {
				return err
			}
			if err := os.WriteFile(store.TokenPath(), []byte(token+"\n"), 0o600); err != nil {
				return err
			}
			fmt.Printf("Saved a token for %s in %s.\n", me.Login, store.TokenPath())
			hintLink()
			return nil
		},
	}
}
