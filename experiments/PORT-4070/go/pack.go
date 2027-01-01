// Package pack reads the same verified chain pack as client.js. Every byte is
// checked against the pinned root before it is decompressed or parsed.
package pack

import (
	"bytes"
	"compress/flate"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sort"
	"sync"
)

// ErrNotAuthentic means the source returned bytes the root does not commit to.
var ErrNotAuthentic = errors.New("pack: bytes do not match the pinned root")

// Chain is one record. Raw keeps every upstream field, including non-HTTP RPC
// URLs, which the generated Go constants drop.
type Chain struct {
	Name           string   `json:"name"`
	ChainID        uint64   `json:"chainId"`
	ShortName      string   `json:"shortName"`
	RPC            []string `json:"rpc"`
	NativeCurrency struct {
		Name     string `json:"name"`
		Symbol   string `json:"symbol"`
		Decimals uint8  `json:"decimals"`
	} `json:"nativeCurrency"`
	Raw json.RawMessage `json:"-"`
}

type ref struct {
	start  uint64
	offset int64
	length int
	hash   [sha256.Size]byte
}

// Registry is safe for concurrent use.
type Registry struct {
	source io.ReaderAt
	refs   []ref
	mu     sync.Mutex
	pages  map[int]map[uint64]*Chain
}

func read(source io.ReaderAt, offset int64, length int, want [sha256.Size]byte) ([]byte, error) {
	data := make([]byte, length)
	if n, err := source.ReadAt(data, offset); n != length {
		return nil, fmt.Errorf("pack: short read: %w", err)
	}
	if sha256.Sum256(data) != want {
		return nil, ErrNotAuthentic
	}
	return data, nil
}

// Open checks the manifest against rootHex, the hex SHA-256 the caller pins.
func Open(source io.ReaderAt, rootHex string, manifestBytes int) (*Registry, error) {
	var root [sha256.Size]byte
	if n, err := hex.Decode(root[:], []byte(rootHex)); err != nil || n != len(root) {
		return nil, errors.New("pack: malformed root")
	}
	manifest, err := read(source, 8, manifestBytes, root)
	if err != nil {
		return nil, err
	}
	refs := make([]ref, binary.LittleEndian.Uint32(manifest))
	for i := range refs {
		entry := manifest[4+48*i:]
		refs[i] = ref{
			start:  binary.LittleEndian.Uint64(entry),
			offset: int64(binary.LittleEndian.Uint32(entry[8:])),
			length: int(binary.LittleEndian.Uint32(entry[12:])),
		}
		copy(refs[i].hash[:], entry[16:48])
	}
	return &Registry{source: source, refs: refs, pages: map[int]map[uint64]*Chain{}}, nil
}

// ChainByID returns nil, nil only when the registry provably has no such chain.
func (r *Registry) ChainByID(id uint64) (*Chain, error) {
	index := sort.Search(len(r.refs), func(i int) bool { return r.refs[i].start > id }) - 1
	r.mu.Lock()
	defer r.mu.Unlock()
	page, ok := r.pages[index]
	if !ok {
		var err error
		if page, err = r.load(r.refs[index]); err != nil {
			return nil, err
		}
		r.pages[index] = page
	}
	return page[id], nil
}

func (r *Registry) load(ref ref) (map[uint64]*Chain, error) {
	data, err := read(r.source, ref.offset, ref.length, ref.hash)
	if err != nil {
		return nil, err
	}
	var records []json.RawMessage
	if err := json.NewDecoder(flate.NewReader(bytes.NewReader(data))).Decode(&records); err != nil {
		return nil, err
	}
	page := make(map[uint64]*Chain, len(records))
	for _, raw := range records {
		chain := &Chain{Raw: raw}
		if err := json.Unmarshal(raw, chain); err != nil {
			return nil, err
		}
		page[chain.ChainID] = chain
	}
	return page, nil
}
