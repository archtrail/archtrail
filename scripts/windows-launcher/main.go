// Command archtrail.exe starts archtrail on Windows with the Node.js shipped in the same
// archive:
//
//	<root>\lib\node.exe <root>\lib\app\node_modules\@archtrail\cli\dist\bin.js <args>
//
// bin\archtrail.cmd does the same, but some package managers (winget) install a command
// only from an .exe. scripts/package.mjs builds this into bin\archtrail.exe.
package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
)

func main() {
	self, err := os.Executable()
	if err != nil {
		fail(err)
	}
	// winget starts the command through a symbolic link: find the real install.
	if resolved, err := filepath.EvalSymlinks(self); err == nil {
		self = resolved
	}
	root := filepath.Dir(filepath.Dir(self))
	node := filepath.Join(root, "lib", "node.exe")
	cli := filepath.Join(root, "lib", "app", "node_modules", "@archtrail", "cli", "dist", "bin.js")

	cmd := exec.Command(node, append([]string{cli}, os.Args[1:]...)...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr

	// Ctrl+C reaches every process on the console, Node.js included. Handle it here, so
	// this process does not exit first, and let Node.js decide how to stop.
	signal.Notify(make(chan os.Signal, 1), os.Interrupt)

	if err := cmd.Run(); err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			os.Exit(exit.ExitCode())
		}
		fail(err)
	}
}

func fail(err error) {
	fmt.Fprintf(os.Stderr, "archtrail: %v\n", err)
	os.Exit(1)
}
