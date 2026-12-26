/-
  chains_oracle: executable differential oracle built from the verified model.

  Usage:
    chains_oracle <compat.tsv> <ethereum-lists.tsv> <chainlist.tsv> <queries.txt>

  Each layer file holds one record per line:
    <chainId> TAB <shortName as lowercase hex> TAB <rpc url> TAB <rpc url> ...
  The queries file holds one decimal chain ID per line.

  The oracle merges the layers with `ChainsFormal.buildRegistryList`, checks the
  result with `ChainsFormal.strictlySortedB`, and answers every query with
  `ChainsFormal.binarySearch` and `ChainsFormal.tsGetChainById`. Output:
    #registry TAB <size> TAB <1 if strictly sorted else 0> TAB <template RPC count>
    <id> TAB - TAB <ts>                                    (miss)
    <id> TAB <shortName hex> TAB <http rpc count> TAB <rpc count> TAB <ts>   (hit)
  where <ts> is 1 when the TypeScript model also returns the record and 0 otherwise.
-/
import ChainsFormal.Parity
import ChainsFormal.TemplateRpc

open ChainsFormal

namespace ChainsOracle

/-- Split a character list on a separator. -/
def splitOnChar (sep : Char) : List Char → List (List Char)
  | [] => [[]]
  | c :: cs =>
    match splitOnChar sep cs with
    | [] => [[]]
    | cur :: rest => if c == sep then [] :: cur :: rest else (c :: cur) :: rest

/-- Parse a non-empty decimal natural number. -/
def parseNat (cs : List Char) : Option Nat :=
  if cs.isEmpty || !cs.all Char.isDigit then none
  else some (cs.foldl (fun acc c => acc * 10 + (c.toNat - '0'.toNat)) 0)

def parseRecord (line : String) : Option ChainRecord :=
  match splitOnChar '\t' line.toList with
  | idChars :: shortChars :: rpcChars =>
    (parseNat idChars).map fun id =>
      { chainId := id, shortName := String.ofList shortChars,
        rpcs := rpcChars.map String.ofList }
  | _ => none

def readLayer (path : String) : IO (List ChainRecord) := do
  let lines ← IO.FS.lines path
  let mut records : Array ChainRecord := #[]
  for line in lines do
    if line.isEmpty then continue
    match parseRecord line with
    | some record => records := records.push record
    | none => throw (IO.userError s!"chains_oracle: malformed record in {path}: {line}")
  return records.toList

def answer (registry : Array ChainRecord) (id : Nat) : String :=
  let ts := match tsGetChainById registry (.int (id : Int)) with
    | some _ => "1"
    | none => "0"
  match binarySearch registry id with
  | none => s!"{id}\t-\t{ts}"
  | some record =>
    s!"{id}\t{record.shortName}\t{(httpRpcs record.rpcs).length}\t{record.rpcs.length}\t{ts}"

end ChainsOracle

open ChainsOracle in
def main (args : List String) : IO UInt32 := do
  match args with
  | [compatPath, ethPath, chainlistPath, queriesPath] =>
    let compat ← readLayer compatPath
    let eth ← readLayer ethPath
    let chainlist ← readLayer chainlistPath
    let merged := buildRegistryList compat eth chainlist
    let registry := merged.toArray
    let templated := (compat ++ eth ++ chainlist).foldl
      (fun acc record => acc + (record.rpcs.length - (stripTemplateRpcs record.rpcs).length)) 0
    let sorted := if strictlySortedB merged then "1" else "0"
    let stdout ← IO.getStdout
    stdout.putStrLn s!"#registry\t{registry.size}\t{sorted}\t{templated}"
    let queries ← IO.FS.lines queriesPath
    for line in queries do
      if line.isEmpty then continue
      match parseNat line.toList with
      | some id => stdout.putStrLn (answer registry id)
      | none =>
        IO.eprintln s!"chains_oracle: malformed query: {line}"
        return 2
    stdout.flush
    return 0
  | _ =>
    IO.eprintln "usage: chains_oracle <compat.tsv> <ethereum-lists.tsv> <chainlist.tsv> <queries.txt>"
    return 2
