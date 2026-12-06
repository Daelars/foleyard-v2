// Tiny walker for the rescan-100k benchmark. Stdlib only.
//
// Recursively enumerates *.wav files under the given root and prints one JSON
// object per line: {"path":"...","size":0,"mtimeMs":1764470400000}.
// The benchmark uses this to measure discovery + stat outside Node; the Go
// child's CPU and RSS are NOT part of the Node process measurements.
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

type entry struct {
	Path    string `json:"path"`
	Size    int64  `json:"size"`
	MtimeMs int64  `json:"mtimeMs"`
}

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: walker <root>")
		os.Exit(2)
	}
	root := os.Args[1]

	out := bufio.NewWriterSize(os.Stdout, 1<<20)
	encoder := json.NewEncoder(out)

	count := 0
	err := filepath.WalkDir(root, func(current string, dirent fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			// Unreadable entries are skipped, matching the production walk's
			// onError behaviour (it reports and continues).
			return nil
		}
		if dirent.IsDir() {
			return nil
		}
		if !strings.EqualFold(filepath.Ext(current), ".wav") {
			return nil
		}
		info, infoErr := dirent.Info()
		if infoErr != nil {
			return nil
		}
		if encodeErr := encoder.Encode(entry{
			Path:    current,
			Size:    info.Size(),
			MtimeMs: info.ModTime().UnixMilli(),
		}); encodeErr != nil {
			return encodeErr
		}
		count++
		return nil
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}

	if err := out.Flush(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Fprintf(os.Stderr, "walker: %d files\n", count)
}
