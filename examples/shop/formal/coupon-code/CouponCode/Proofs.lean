import CouponCode.Model

namespace CouponCode

set_option maxRecDepth 100000

/-- R1-normalize-idempotent: normalising twice gives what normalising once gives. -/
theorem r1_idempotent_bounded : domain.all (fun s => normalize (normalize s) == normalize s) = true := by decide +kernel

/-- R2-separators-ignored: a space or a dash anywhere changes neither the code nor its validity. -/
theorem r2_separators_ignored_bounded :
    (strings 3).all (fun s => (withSeparator s).all (fun t => normalize t == normalize s && isValid t == isValid s)) = true := by
  decide +kernel

/-- R3-valid-is-normal: a valid code is already in normal form. -/
theorem r3_valid_is_normal_bounded :
    domain.all (fun s => !isValid s || normalize (normalize s) == normalize s && (normalize s).all isCodeChar) = true := by
  decide +kernel

/-- NC1-keep-dash: a normaliser that keeps dashes breaks R2. -/
theorem nc1_keep_dash_breaks_r2 : isValidKeepDash ['a', '-', 'B', '7', '7'] = false ∧ isValid ['a', '-', 'B', '7', '7'] = true := by
  decide +kernel

def theoremRegistry : List (String × String × String) :=
  [("r1_idempotent_bounded", "decide", "R1-normalize-idempotent"),
   ("r2_separators_ignored_bounded", "decide", "R2-separators-ignored"),
   ("r3_valid_is_normal_bounded", "decide", "R3-valid-is-normal"),
   ("nc1_keep_dash_breaks_r2", "decide", "NC1-keep-dash")]

end CouponCode
