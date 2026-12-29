// Package formaltest holds what the formal-model table specs share.
package formaltest

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// Rule checks one table row of a formal model rule. knownViolation is the rule id
// the code breaks today, or empty when the rule must hold: a known violation passes
// while the code breaks the rule and fails once the code is fixed.
func Rule(t testing.TB, holds bool, knownViolation, detail string) {
	t.Helper()
	switch {
	case knownViolation == "":
		assert.Truef(t, holds, "rule broken: %s", detail)
	case holds:
		assert.Failf(t, "known violation no longer reproduces",
			"%s: this case no longer breaks the rule: drop its marker, and set the rule to holds in its manifest once no case needs one: %s", knownViolation, detail)
	default:
		t.Logf("known violation %s reproduced: %s", knownViolation, detail)
	}
}
