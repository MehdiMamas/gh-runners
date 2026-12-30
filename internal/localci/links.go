package localci

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// symlink creates a link inside root; tests swap it to act like a PC that
// refuses links.
var symlink = (*os.Root).Symlink

// pendingLink is a tarball symlink the OS refused to create. target is its
// place inside the workspace.
type pendingLink struct{ target, linkname string }

// resolveLinks stands in for symlinks the OS refused: it copies what each
// link points at, when that is inside root. It goes in passes so a link to a
// link works. A link to a folder holding itself is never copied (it would
// copy into itself), and neither is one whose name is taken: on a disk that
// ignores case, "x" may already be a link "X" to somewhere else. Links it
// can't resolve come back as log lines.
func resolveLinks(root *os.Root, links []pendingLink) []string {
	var skipped []string
	skip := func(l pendingLink, why string) {
		skipped = append(skipped, fmt.Sprintf("skipped symlink %s -> %s (%s)", filepath.ToSlash(l.target), l.linkname, why))
	}
	for progress := true; progress && len(links) > 0; {
		progress = false
		var left []pendingLink
		for _, l := range links {
			if _, err := root.Lstat(l.target); err == nil {
				skip(l, "something with that name exists already")
				continue
			}
			src := filepath.Join(filepath.Dir(l.target), filepath.FromSlash(l.linkname))
			if filepath.IsAbs(l.linkname) || !filepath.IsLocal(src) || src == "." || strings.HasPrefix(l.target, src+string(filepath.Separator)) || copyLinkTarget(root, src, l.target) != nil {
				left = append(left, l)
				continue
			}
			progress = true
		}
		links = left
	}
	for _, l := range links {
		skip(l, "this PC can't create symlinks")
	}
	return skipped
}

// copyLinkTarget copies a file (keeping its mode) or a directory (skipping the
// symlinks inside it) from src to dst, both inside root.
func copyLinkTarget(root *os.Root, src, dst string) error {
	info, err := root.Stat(src)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return copyFile(root, src, dst, info.Mode())
	}
	if err := root.MkdirAll(dst, 0o755); err != nil {
		return err
	}
	return fs.WalkDir(root.FS(), filepath.ToSlash(src), func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		p = filepath.FromSlash(p)
		rel, err := filepath.Rel(src, p)
		if err != nil {
			return err
		}
		out := filepath.Join(dst, rel)
		switch {
		case d.Type()&fs.ModeSymlink != 0:
			return nil
		case d.IsDir():
			return root.MkdirAll(out, 0o755)
		}
		fi, err := d.Info()
		if err != nil {
			return err
		}
		return copyFile(root, p, out, fi.Mode())
	})
}

func copyFile(root *os.Root, src, dst string, mode fs.FileMode) error {
	r, err := root.Open(src)
	if err != nil {
		return err
	}
	defer r.Close()
	if err := root.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	w, err := root.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode&0o777|0o200)
	if err != nil {
		return err
	}
	_, err = io.Copy(w, r)
	if cerr := w.Close(); err == nil {
		err = cerr
	}
	return err
}
