/-
  pack_oracle <pages.tsv> <queries.txt>

  pages.tsv: "P" TAB start, followed by that page's records, "R" TAB id TAB JSON.
  Runs the proved checker `coversB` on the decoded pack (exit 1 if it fails), then
  answers every query with the proved `select` and `find`: id TAB (JSON or "-").
-/
import ChainsPack.Pages
open ChainsPack

abbrev Rec := Nat × String

def main (args : List String) : IO UInt32 := do
  let [pagesPath, queriesPath] := args
    | IO.eprintln "usage: pack_oracle <pages.tsv> <queries.txt>"; return 2
  let mut pages : List (Nat × List Rec) := []
  let mut recs : List Rec := []
  -- Read backwards so every list is built by cons.
  for line in (← IO.FS.lines pagesPath).reverse do
    match line.splitOn "\t" with
    | ["P", start] =>
      let some s := start.toNat? | throw (IO.userError s!"bad start {start}")
      pages := (s, recs) :: pages
      recs := []
    | ["R", id, json] =>
      let some n := id.toNat? | throw (IO.userError s!"bad id {id}")
      recs := (n, json) :: recs
    | _ => throw (IO.userError "malformed line")
  unless recs.isEmpty && (pages.head?.map Prod.fst) == some 0 && coversB Prod.fst pages do
    IO.eprintln "pack_oracle: page table does not cover the ID space"
    return 1
  let out ← IO.getStdout
  for line in ← IO.FS.lines queriesPath do
    let some id := line.toNat? | throw (IO.userError s!"bad query {line}")
    let answer := (select pages id).bind fun rs => find Prod.fst rs id
    out.putStrLn s!"{line}\t{(answer.map Prod.snd).getD "-"}"
  return 0
