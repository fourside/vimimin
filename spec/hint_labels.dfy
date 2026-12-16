// Hint labels (src/core/hint-label.ts) and their filtering
// (src/core/hint-filter.ts). GenerateLabels and FilterLabels mirror the
// TypeScript line by line; the lemmas prove that typing hint keys selects
// exactly the typed label and ends the hint mode within Length(count) keys.

const HINT_CHARS := "asdfghjkl"
const BASE := 9

import opened Std.Arithmetic.DivMod

function Pow(b: nat, e: nat): nat
  ensures b > 0 ==> Pow(b, e) >= 1
{
  if e == 0 then 1 else b * Pow(b, e - 1)
}

// The smallest length >= 1 whose labels can name `count` targets.
function Length(count: nat): nat
  requires count > 0
  decreases count - Pow(BASE, 1)
{
  LengthFrom(count, 1)
}

function LengthFrom(count: nat, length: nat): nat
  requires length >= 1
  decreases if Pow(BASE, length) < count then count - Pow(BASE, length) else 0
{
  PowGrows(length);
  if Pow(BASE, length) < count then LengthFrom(count, length + 1) else length
}

// The `length` base-9 digits of i, most significant first.
function Encode(i: nat, length: nat): string {
  if length == 0 then ""
  else [HINT_CHARS[(i / Pow(BASE, length - 1)) % BASE]] + Encode(i, length - 1)
}

method GenerateLabels(count: int) returns (labels: seq<string>)
  ensures count <= 0 ==> labels == []
  ensures count > 0 ==> |labels| == count
  ensures count > 0 ==> forall k :: 0 <= k < count ==> labels[k] == Encode(k, Length(count))
{
  if count <= 0 {
    return [];
  }

  var base := |HINT_CHARS|;
  var length := 1;
  while Pow(base, length) < count
    invariant length >= 1
    invariant LengthFrom(count, length) == Length(count)
    decreases count - Pow(base, length)
  {
    PowGrows(length);
    length := length + 1;
  }

  labels := [];
  var i := 0;
  while i < count
    invariant 0 <= i <= count
    invariant |labels| == i
    invariant forall k :: 0 <= k < i ==> labels[k] == Encode(k, length)
  {
    var text := "";
    var n := i;
    var j := 0;
    while j < length
      invariant 0 <= j <= length
      invariant n == i / Pow(base, j)
      invariant text == Encode(i, j)
    {
      DivPow(i, j);
      text := [HINT_CHARS[n % base]] + text;
      n := n / base;
      j := j + 1;
    }
    labels := labels + [text];
    i := i + 1;
  }
}

datatype FilterResult =
  | Narrowed(remaining: seq<string>)
  | Matched(matched: string)
  | NoMatch

function Starting(input: string, labels: seq<string>): seq<string> {
  if |labels| == 0 then []
  else (if input <= labels[0] then [labels[0]] else []) + Starting(input, labels[1..])
}

function FilterLabels(input: string, labels: seq<string>): FilterResult {
  if input == "" then Narrowed(labels)
  else
    var remaining := Starting(input, labels);
    if |remaining| == 0 then NoMatch
    else if |remaining| == 1 && remaining[0] == input then Matched(remaining[0])
    else Narrowed(remaining)
}

// The labels GenerateLabels returns for `count` targets.
ghost predicate Generated(labels: seq<string>, count: nat) {
  count > 0
  && |labels| == count
  && forall k :: 0 <= k < count ==> labels[k] == Encode(k, Length(count))
}

// Every label has the same length, so none is a prefix of another...
lemma LabelsHaveLength(labels: seq<string>, count: nat, k: nat)
  requires Generated(labels, count)
  requires k < count
  ensures |labels[k]| == Length(count)
{
  EncodeLength(k, Length(count));
}

// ...and different targets get different labels.
lemma LabelsDistinct(labels: seq<string>, count: nat, a: nat, b: nat)
  requires Generated(labels, count)
  requires a < count && b < count && a != b
  ensures labels[a] != labels[b]
{
  var length := Length(count);
  LengthFits(count);
  DecodeEncode(a, length);
  DecodeEncode(b, length);
  SmallMod(a, Pow(BASE, length));
  SmallMod(b, Pow(BASE, length));
}

// Safety: a key sequence shorter than the labels never selects a target.
lemma ShortInputNeverMatches(labels: seq<string>, count: nat, input: string)
  requires Generated(labels, count)
  requires |input| < Length(count)
  ensures !FilterLabels(input, labels).Matched?
{
  if input != "" {
    StartingFrom(input, labels);
    var remaining := Starting(input, labels);
    if |remaining| == 1 && remaining[0] == input {
      assert remaining[0] in labels;
      var k :| 0 <= k < count && labels[k] == remaining[0];
      LabelsHaveLength(labels, count, k);
    }
  }
}

// Liveness and selection: after Length(count) keys the hint mode ends, and it
// selects a target exactly when the keys spell that target's label.
lemma FullInputEndsSession(labels: seq<string>, count: nat, input: string)
  requires Generated(labels, count)
  requires |input| == Length(count)
  ensures input in labels ==> FilterLabels(input, labels) == Matched(input)
  ensures input !in labels ==> FilterLabels(input, labels) == NoMatch
{
  LengthPositive(count);
  StartingFrom(input, labels);
  var remaining := Starting(input, labels);
  forall r | r in remaining
    ensures r == input
  {
    var k :| 0 <= k < count && labels[k] == r;
    LabelsHaveLength(labels, count, k);
  }
  if input in labels {
    var k :| 0 <= k < count && labels[k] == input;
    StartingKeepsIndex(input, labels, k);
    OnlyOne(labels, count, remaining, input);
  } else if |remaining| > 0 {
    assert remaining[0] in remaining;
  }
}

// Reachability: every proper prefix of a label keeps that label on screen.
lemma PrefixKeepsLabel(labels: seq<string>, count: nat, k: nat, input: string)
  requires Generated(labels, count)
  requires k < count
  requires input != "" && input < labels[k]
  ensures FilterLabels(input, labels).Narrowed?
  ensures labels[k] in FilterLabels(input, labels).remaining
{
  LabelsHaveLength(labels, count, k);
  ShortInputNeverMatches(labels, count, input);
  StartingKeepsIndex(input, labels, k);
}

// --- supporting lemmas ---

lemma PowGrows(e: nat)
  ensures Pow(BASE, e + 1) > Pow(BASE, e) >= 1
{
  if e > 0 {
    PowGrows(e - 1);
  }
}

lemma LengthPositive(count: nat)
  requires count > 0
  ensures Length(count) >= 1
{
  LengthFromBounds(count, 1);
}

lemma LengthFits(count: nat)
  requires count > 0
  ensures count <= Pow(BASE, Length(count))
{
  LengthFromBounds(count, 1);
}

lemma LengthFromBounds(count: nat, length: nat)
  requires length >= 1
  ensures LengthFrom(count, length) >= length
  ensures count <= Pow(BASE, LengthFrom(count, length))
  decreases if Pow(BASE, length) < count then count - Pow(BASE, length) else 0
{
  PowGrows(length);
  if Pow(BASE, length) < count {
    LengthFromBounds(count, length + 1);
  }
}

lemma EncodeLength(i: nat, length: nat)
  ensures |Encode(i, length)| == length
{
  if length > 0 {
    EncodeLength(i, length - 1);
  }
}

// i / 9^(j+1) == (i / 9^j) / 9, the step from one digit to the next.
lemma DivPow(i: nat, j: nat)
  ensures i / Pow(BASE, j + 1) == (i / Pow(BASE, j)) / BASE
{
  PowGrows(j);
  var p := Pow(BASE, j);
  DivDiv(i, p, BASE);
}

lemma DivDiv(i: nat, p: nat, q: nat)
  requires p > 0 && q > 0
  ensures i / (p * q) == (i / p) / q
{
  var a := i / p;
  var b := a / q;
  assert i == p * a + i % p;
  assert a == q * b + a % q;
  assert i == p * q * b + (p * (a % q) + i % p) by {
    assert p * a == p * (q * b + a % q);
  }
  assert 0 <= p * (a % q) + i % p < p * q by {
    assert a % q <= q - 1;
    assert p * (a % q) <= p * (q - 1);
  }
  DivUnique(i, p * q, b, p * (a % q) + i % p);
}

lemma DivUnique(i: nat, d: nat, q: nat, r: nat)
  requires d > 0 && r < d && i == d * q + r
  ensures i / d == q && i % d == r
{
  LemmaFundamentalDivModConverse(i, d, q, r);
}

lemma SmallMod(i: nat, d: nat)
  requires i < d
  ensures i % d == i
{
}

function IndexOf(c: char): nat {
  if c == 'a' then 0 else if c == 's' then 1 else if c == 'd' then 2
  else if c == 'f' then 3 else if c == 'g' then 4 else if c == 'h' then 5
  else if c == 'j' then 6 else if c == 'k' then 7 else 8
}

function Decode(s: string): nat {
  if |s| == 0 then 0 else IndexOf(s[0]) * Pow(BASE, |s| - 1) + Decode(s[1..])
}

lemma DecodeEncode(i: nat, length: nat)
  ensures Decode(Encode(i, length)) == i % Pow(BASE, length)
{
  if length > 0 {
    var p := Pow(BASE, length - 1);
    var digit := (i / p) % BASE;
    PowGrows(length - 1);
    EncodeLength(i, length - 1);
    assert IndexOf(HINT_CHARS[digit]) == digit;
    DecodeEncode(i, length - 1);
    assert Encode(i, length)[1..] == Encode(i, length - 1);
    ModPow(i, p);
  }
}

// i % (9p) == ((i / p) % 9) * p + i % p
lemma ModPow(i: nat, p: nat)
  requires p > 0
  ensures i % (BASE * p) == ((i / p) % BASE) * p + i % p
{
  var a := i / p;
  assert i == p * a + i % p;
  assert a == BASE * (a / BASE) + a % BASE;
  assert i == (BASE * p) * (a / BASE) + ((a % BASE) * p + i % p) by {
    assert p * a == p * (BASE * (a / BASE) + a % BASE);
  }
  assert (a % BASE) * p + i % p < BASE * p by {
    assert a % BASE <= BASE - 1;
    assert (a % BASE) * p <= (BASE - 1) * p;
  }
  DivUnique(i, BASE * p, a / BASE, (a % BASE) * p + i % p);
}

lemma StartingFrom(input: string, labels: seq<string>)
  ensures forall r :: r in Starting(input, labels) ==> r in labels && input <= r
{
  if |labels| > 0 {
    StartingFrom(input, labels[1..]);
  }
}

lemma StartingKeepsIndex(input: string, labels: seq<string>, k: nat)
  requires k < |labels| && input <= labels[k]
  ensures labels[k] in Starting(input, labels)
{
  if k > 0 {
    StartingKeepsIndex(input, labels[1..], k - 1);
  }
}

lemma OnlyOne(labels: seq<string>, count: nat, remaining: seq<string>, input: string)
  requires Generated(labels, count)
  requires remaining == Starting(input, labels)
  requires forall r :: r in remaining ==> r == input
  requires input in remaining
  ensures |remaining| == 1 && remaining[0] == input
{
  forall a, b | 0 <= a < b < |labels|
    ensures labels[a] != labels[b]
  {
    LabelsDistinct(labels, count, a, b);
  }
  StartingDistinct(input, labels);
}

// Without duplicates, at most one label equals the input.
lemma StartingDistinct(input: string, labels: seq<string>)
  requires forall a, b :: 0 <= a < b < |labels| ==> labels[a] != labels[b]
  requires forall r :: r in Starting(input, labels) ==> r == input
  ensures |Starting(input, labels)| <= 1
{
  if |labels| > 0 {
    var rest := labels[1..];
    var head := if input <= labels[0] then [labels[0]] else [];
    assert Starting(input, labels) == head + Starting(input, rest);
    forall r | r in Starting(input, rest)
      ensures r == input
    {
      assert r in head + Starting(input, rest);
    }
    StartingDistinct(input, rest);
    if input <= labels[0] && |Starting(input, rest)| == 1 {
      var r := Starting(input, rest)[0];
      assert r in Starting(input, rest);
      assert labels[0] in Starting(input, labels);
      assert r == input && labels[0] == input;
      StartingFrom(input, rest);
      var k :| 0 <= k < |rest| && rest[k] == r;
      assert labels[k + 1] == labels[0];
    }
  }
}
