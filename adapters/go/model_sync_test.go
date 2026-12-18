package formaltest

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const formalRoot = "../../formal"

func TestModelSync(t *testing.T) {
	t.Parallel()

	t.Run("it_should_list_every_modelled_component_in_components_txt", func(t *testing.T) {
		t.Parallel()

		manifests, err := filepath.Glob(filepath.Join(formalRoot, "*", "manifest.json"))
		require.NoError(t, err)
		modelled := make([]string, 0, len(manifests))
		for _, manifest := range manifests {
			modelled = append(modelled, filepath.Base(filepath.Dir(manifest)))
		}
		sort.Strings(modelled)

		assert.Equal(t, modelled, listedComponents(t), "formal/components.txt against formal/*/manifest.json")
	})

	t.Run("it_should_keep_components_txt_sorted_and_duplicate_free", func(t *testing.T) {
		t.Parallel()

		listed := listedComponents(t)
		assert.True(t, sort.StringsAreSorted(listed), "formal/components.txt is not sorted: %v", listed)
		seen := map[string]bool{}
		for _, id := range listed {
			assert.False(t, seen[id], "formal/components.txt lists %s twice", id)
			seen[id] = true
		}
	})
}

func TestRule(t *testing.T) {
	t.Parallel()

	t.Run("it_should_pass_a_holding_row_and_a_reproduced_known_violation", func(t *testing.T) {
		t.Parallel()

		Rule(t, true, "", "holding row")
		Rule(t, false, "R1-example", "reproduced known violation")
	})

	t.Run("it_should_fail_a_broken_rule_and_a_fixed_known_violation", func(t *testing.T) {
		t.Parallel()

		broken := &failureRecorder{TB: t}
		Rule(broken, false, "", "broken row")
		assert.True(t, broken.failed, "a broken rule with no known violation must fail")

		fixed := &failureRecorder{TB: t}
		Rule(fixed, true, "R1-example", "fixed known violation")
		assert.True(t, fixed.failed, "a known violation that no longer reproduces must fail")
	})
}

// failureRecorder records a failure instead of failing the running test,
// so the negative controls of Rule can be checked.
type failureRecorder struct {
	testing.TB
	failed bool
}

func (r *failureRecorder) Errorf(string, ...any) {
	r.failed = true
}

// listedComponents reads formal/components.txt, one component id per line.
func listedComponents(t *testing.T) []string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(formalRoot, "components.txt"))
	require.NoError(t, err)
	listed := []string{}
	for _, line := range strings.Split(string(raw), "\n") {
		if id := strings.TrimSpace(line); id != "" {
			listed = append(listed, id)
		}
	}
	return listed
}
