package cli

import (
	"fmt"

	"github.com/spf13/cobra"

	"github.com/MehdiMamas/gh-runners/internal/fleet"
	"github.com/MehdiMamas/gh-runners/internal/store"
)

func newRelayCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "relay [address|off]",
		Short: "Show or set your own relay for PCs that can't reach each other directly",
		Long: `Your PCs link directly. When they can't, they can meet through a relay that
you run yourself; gh-runners comes with none switched on. This shows or sets
its address for every PC signed in to your GitHub account, within a minute.
"off" goes back to direct links only.

Each PC sends its GitHub token to the relay, which uses it to check whose PCs
to pair. Only use a relay you run or trust. How to run one:
https://github.com/MehdiMamas/gh-runners/tree/main/relay

GH_RUNNERS_RELAY_URL sets it for one PC only and wins over this.`,
		Args: cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			if v, set := fleet.RelayURLFromEnv(); set {
				if v == "" {
					v = "no relay"
				}
				fmt.Printf("This PC: %s (from GH_RUNNERS_RELAY_URL)\n", v)
			}
			dir := &fleet.Directory{Dir: store.FleetDir(), Client: client}
			if len(args) == 0 {
				u, err := dir.AccountRelay(ctx(cmd))
				if err != nil {
					return err
				}
				if u == "" {
					fmt.Println("Your account: no relay. Your PCs link directly.")
				} else {
					fmt.Printf("Your account: %s\n", u)
				}
				return nil
			}
			u := args[0]
			if u == "off" {
				u = ""
			}
			if err := dir.SetAccountRelay(ctx(cmd), u); err != nil {
				return err
			}
			if u == "" {
				fmt.Println("No relay. Your PCs link directly.")
				return nil
			}
			fmt.Printf("Your PCs use %s when they can't link directly. They pick it up within a minute.\n", u)
			return nil
		},
	}
}
