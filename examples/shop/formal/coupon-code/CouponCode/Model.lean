namespace CouponCode

abbrev Str := List Char

/-- src/couponCode.js:10: spaces and dashes are removed. -/
def isSep (c : Char) : Bool := c == ' ' || c == '-'

/-- src/couponCode.js:10: letters are upper-cased (ASCII). -/
def upper (c : Char) : Char := if 'a' ≤ c && c ≤ 'z' then Char.ofNat (c.toNat - 32) else c

def normalize (s : Str) : Str := (s.filter (fun c => !isSep c)).map upper

/-- src/couponCode.js:1: four to eight upper-case letters or digits. -/
def isCodeChar (c : Char) : Bool := ('A' ≤ c && c ≤ 'Z') || ('0' ≤ c && c ≤ '9')

def isValid (s : Str) : Bool :=
  let n := normalize s
  4 ≤ n.length && n.length ≤ 8 && n.all isCodeChar

/-- The negative control: a normaliser that forgets the dashes. -/
def normalizeKeepDash (s : Str) : Str := (s.filter (fun c => c != ' ')).map upper

def isValidKeepDash (s : Str) : Bool :=
  let n := normalizeKeepDash s
  4 ≤ n.length && n.length ≤ 8 && n.all isCodeChar

/-- The bounded input space: every string of length 0 to 4 over this alphabet. -/
def alphabet : List Char := ['a', 'B', '7', ' ', '-']

def strings : Nat → List Str
  | 0 => [[]]
  | n + 1 => strings n ++ ((strings n).filter (·.length == n)).flatMap (fun s => alphabet.map (fun c => s ++ [c]))

def domain : List Str := strings 4

/-- Insert one separator at every position. -/
def withSeparator (s : Str) : List Str :=
  (List.range (s.length + 1)).flatMap (fun i => [' ', '-'].map (fun c => s.take i ++ [c] ++ s.drop i))

end CouponCode
