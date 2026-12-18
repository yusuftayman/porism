import CouponCode

open CouponCode

def jsonString (s : String) : String :=
  "\"" ++ (s.toList.map (fun c => if c == '"' then "\\\"" else if c == '\\' then "\\\\" else c.toString)).foldl (· ++ ·) "" ++ "\""

def tableRows : List Str :=
  (strings 3) ++ [['a', 'b', 'c', 'd'], ['s', 'a', 'v', 'e', '-', '1', '0'], ['A', 'B', 'C'], ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
    [' ', 'w', 'i', 'n', 't', 'e', 'r', ' '], ['x', '-', '-', 'y', '1', '2']]

def row (i : Nat) (s : Str) : String :=
  let rule := if isValid s then "R3-valid-is-normal" else "R2-separators-ignored"
  "    { \"id\": \"row-" ++ toString i ++ "\", \"rule\": \"" ++ rule ++ "\", \"input\": " ++ jsonString (String.ofList s)
    ++ ", \"expected\": { \"normalized\": " ++ jsonString (String.ofList (normalize s))
    ++ ", \"valid\": " ++ (if isValid s then "true" else "false") ++ " } }"

def table : String :=
  let rows := (tableRows.zipIdx.map (fun (s, i) => row i s))
  "{\n  \"schema\": \"formal-table@1\",\n  \"component\": \"coupon-code\",\n  \"generated_by\": \"lake exe tables coupon\",\n"
    ++ "  \"model_sha256\": \"<pending>\",\n  \"rows_sha256\": \"<pending>\",\n  \"rows\": [\n"
    ++ ",\n".intercalate rows ++ "\n  ]\n}"

def main (args : List String) : IO UInt32 := do
  match args with
  | ["coupon"] => IO.println table; pure 0
  | ["theorems"] =>
    for (name, kind, tag) in theoremRegistry do
      IO.println s!"{name}\t{kind}\t{tag}"
    pure 0
  | _ => IO.eprintln "usage: tables coupon | theorems"; pure 2
