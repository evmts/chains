package main

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	chains "github.com/evmts/chains/src"
)

const streamChildEnv = "CHAINS_LOOKUP_STREAM_CHILD"

// TestStreamChild is the command itself when startLookup re-executes this binary.
func TestStreamChild(t *testing.T) {
	if os.Getenv(streamChildEnv) != "1" {
		return
	}
	os.Args = append([]string{"chains-lookup"}, os.Args[slices.Index(os.Args, "--")+1:]...)
	main()
	os.Exit(0)
}

// startLookup runs the command to completion. os/exec drains in-memory writers
// concurrently and stdin is the null device, so full pipes cannot deadlock.
func startLookup(t *testing.T, stdout io.Writer, args ...string) (int, string) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	cmd := exec.Command(self, append([]string{"-test.run=^TestStreamChild$", "--"}, args...)...)
	cmd.Env = append(os.Environ(), streamChildEnv+"=1", "GOCOVERDIR="+t.TempDir())
	cmd.Stdout, cmd.Stderr = stdout, &stderr
	var exit *exec.ExitError
	if err := cmd.Run(); err != nil && !errors.As(err, &exit) {
		t.Fatal(err)
	}
	return cmd.ProcessState.ExitCode(), stderr.String()
}

func queryFile(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "queries.txt")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func requireFailure(t *testing.T, code int, stderr, want string) {
	t.Helper()
	if code != 1 || !strings.HasPrefix(stderr, "chains-lookup: ") || !strings.Contains(stderr, want) ||
		!strings.HasSuffix(stderr, "\n") || strings.Count(stderr, "\n") != 1 {
		t.Fatalf("exit %d, stderr %q; want exit 1 and one diagnostic line containing %q", code, stderr, want)
	}
}

func header() string { return fmt.Sprintf("#registry\t%d\n", len(chains.AllChains)) }

func hitLine(chain chains.Chain) string {
	return fmt.Sprintf("%d\t%x\t%d\n", chain.ChainID, chain.ShortName, len(chain.RPC))
}

func TestStreamSuccessOutput(t *testing.T) {
	first, last := chains.AllChains[0], chains.AllChains[len(chains.AllChains)-1]
	// Every record interleaved with misses overflows the command's write buffer.
	var queries, answers strings.Builder
	for i, chain := range chains.AllChains {
		miss := math.MaxUint64 - uint64(i)
		fmt.Fprintf(&queries, "%d\n%d\n", chain.ChainID, miss)
		fmt.Fprintf(&answers, "%s%d\t-\n", hitLine(chain), miss)
	}
	for _, tc := range []struct{ name, input, want string }{
		{"empty file", "", ""},
		{"only blank lines", "\n\n\n", ""},
		{"zero and maximum", "0\n18446744073709551615\n", "0\t-\n18446744073709551615\t-\n"},
		{"order, duplicates, blanks and unterminated final line",
			fmt.Sprintf("\n%d\n\n0\n%d\n%d", last.ChainID, first.ChainID, last.ChainID),
			hitLine(last) + "0\t-\n" + hitLine(first) + hitLine(last)},
		{"whole registry", queries.String(), answers.String()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var stdout bytes.Buffer
			code, stderr := startLookup(t, &stdout, queryFile(t, tc.input))
			if code != 0 || stderr != "" {
				t.Fatalf("exit %d, stderr %q", code, stderr)
			}
			if want := header() + tc.want; stdout.String() != want {
				t.Fatalf("stdout differs (%d bytes, want %d) for input %.80q", stdout.Len(), len(want), tc.input)
			}
		})
	}
}

func TestStreamInputFailures(t *testing.T) {
	first := chains.AllChains[0]
	good := fmt.Sprintf("%d\n0\n", first.ChainID)
	answered := header() + hitLine(first) + "0\t-\n"
	check := func(name, path, want string) {
		t.Run(name, func(t *testing.T) {
			var stdout bytes.Buffer
			code, stderr := startLookup(t, &stdout, path)
			requireFailure(t, code, stderr, want)
			// Buffering may withhold answers, but nothing may follow the failure.
			if !strings.HasPrefix(answered, stdout.String()) {
				t.Fatalf("stdout %q is not a prefix of the valid answers %q", stdout.String(), answered)
			}
		})
	}
	for _, bad := range []string{"-1", "+1", " 1", "1 ", " ", "0x1", "1_0", "1.0", "18446744073709551616"} {
		check(fmt.Sprintf("malformed %q", bad), queryFile(t, good+bad+"\n1\n"), fmt.Sprintf("malformed query %q", bad))
	}
	tooLong := strings.Repeat("9", bufio.MaxScanTokenSize)
	check("line too long", queryFile(t, good+tooLong+"\n1\n"), bufio.ErrTooLong.Error())
	check("unreadable directory", t.TempDir(), "")
	missing := filepath.Join(t.TempDir(), "missing.txt")
	check("missing file", missing, missing)
}

func TestStreamUsageFailures(t *testing.T) {
	path := queryFile(t, "1\n")
	for _, args := range [][]string{nil, {path, path}} {
		var stdout bytes.Buffer
		code, stderr := startLookup(t, &stdout, args...)
		requireFailure(t, code, stderr, "usage: chains-lookup <queries.txt>")
		if stdout.Len() != 0 {
			t.Fatalf("%d arguments wrote %q to stdout", len(args), stdout.String())
		}
	}
}

func TestStreamReportsWriteFailure(t *testing.T) {
	// A read-only descriptor rejects writes without the SIGPIPE of a closed pipe.
	for name, input := range map[string]string{"final flush": "1\n", "full buffer": strings.Repeat("0\n", 4096)} {
		t.Run(name, func(t *testing.T) {
			path := queryFile(t, input)
			readOnly, err := os.Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer readOnly.Close()
			code, stderr := startLookup(t, readOnly, path)
			requireFailure(t, code, stderr, "write ")
		})
	}
}

// Check the errors returned to main too. In particular, the wrapped filesystem
// and scanner errors must still be recoverable before the CLI formats them.
func TestRunErrors(t *testing.T) {
	if err := run([]string{"chains-lookup"}); err == nil || !strings.Contains(err.Error(), "usage:") {
		t.Fatalf("missing argument: %v", err)
	}
	missing := filepath.Join(t.TempDir(), "absent")
	if err := run([]string{"chains-lookup", missing}); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("missing file: %v", err)
	}
	tooLong := queryFile(t, strings.Repeat("1", bufio.MaxScanTokenSize))
	if err := run([]string{"chains-lookup", tooLong}); !errors.Is(err, bufio.ErrTooLong) {
		t.Fatalf("oversized line: %v", err)
	}
	negative := queryFile(t, "-1\n")
	if err := run([]string{"chains-lookup", negative}); !errors.Is(err, strconv.ErrSyntax) {
		t.Fatalf("signed query: %v", err)
	}
}

func TestRunRejectsIndexDisagreement(t *testing.T) {
	// The map is exported and mutable. If a consumer deletes an entry,
	// a real hit must never silently turn into a miss.
	id := chains.AllChains[0].ChainID
	path := queryFile(t, fmt.Sprintln(id))
	original := chains.ChainByID[id]
	defer func() { chains.ChainByID[id] = original }()
	delete(chains.ChainByID, id)
	err := run([]string{"chains-lookup", path})
	if err == nil || !strings.Contains(err.Error(), fmt.Sprintf("ChainByID[%d]", id)) {
		t.Fatalf("inconsistent index: %v", err)
	}
}
