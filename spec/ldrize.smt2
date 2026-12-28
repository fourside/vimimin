; findItemScroll (src/core/ldrize.ts) over real numbers (not IEEE doubles).
; "next" returns the first item in DOM order whose resting offset is above the
; threshold, "prev" the last one below minus the threshold. Each check is
; preceded by the result it should give: unsat proves the property, sat finds
; the example the comment describes.

(set-option :produce-models true)

(declare-const vh Real)
(declare-const t Real)
(assert (> vh 0.0))
(assert (>= t 0.0))

; How far to scroll so the item is centered, or top-aligned when taller than
; the viewport.
(define-fun offset ((top Real) (h Real)) Real
  (ite (>= h vh) top (- top (/ (- vh h) 2.0))))

(define-fun lowest ((a Real) (b Real)) Real (ite (<= a b) a b))

; a comes before b in the DOM
(declare-const top_a Real)
(declare-const h_a Real)
(declare-const top_b Real)
(declare-const h_b Real)

(define-fun visible () Bool (and (> h_a 0.0) (> h_b 0.0)))
(define-fun stacked () Bool (>= top_b (+ top_a h_a)))

; --- 1. Without a layout assumption, "first" is not "nearest"
; expect: sat
(echo "1. DOM order alone: next can pass over a nearer item")
(push)
(assert visible)
(assert (<= top_a top_b))
(assert (> (offset top_a h_a) t))
(assert (> (offset top_b h_b) t))
(assert (< (offset top_b h_b) (offset top_a h_a)))
(check-sat)
(get-value (vh t top_a h_a top_b h_b))
(pop)

; --- 2. Stacked items have non-decreasing offsets, so the first offset above
; the threshold is the smallest one and the last below -t the largest one.
; By induction over neighbours this holds for the whole list.
; expect: unsat
(echo "2. stacked items: offsets never decrease")
(push)
(assert visible)
(assert stacked)
(assert (< (offset top_b h_b) (offset top_a h_a)))
(check-sat)
(pop)

; --- 3. The gap between neighbouring offsets is at least half their heights
; (each capped at the viewport), so no item is skipped while
; min(h, vh) > t for every item.
; expect: unsat
(echo "3. stacked items: offsets are at least (min(h_a,vh)+min(h_b,vh))/2 apart")
(push)
(assert visible)
(assert stacked)
(assert (< (- (offset top_b h_b) (offset top_a h_a))
           (/ (+ (lowest h_a vh) (lowest h_b vh)) 2.0)))
(check-sat)
(pop)

; expect: unsat
(echo "3a. once centered on a, next moves to b when min(h, vh) > t")
(push)
(assert visible)
(assert stacked)
(assert (> (lowest h_a vh) t))
(assert (> (lowest h_b vh) t))
(assert (= (offset top_a h_a) 0.0))
(assert (<= (offset top_b h_b) t))
(check-sat)
(pop)

; expect: sat
(echo "3b. items no taller than t can be skipped")
(push)
(assert visible)
(assert stacked)
(assert (= (offset top_a h_a) 0.0))
(assert (> (offset top_b h_b) 0.0))
(assert (<= (offset top_b h_b) t))
(check-sat)
(get-value (vh t top_a h_a top_b h_b))
(pop)

; --- 4. Scrolling by the returned offset rests the item: its offset becomes
; 0, so the same item is not returned again.
; expect: unsat
(echo "4. after scrolling by its offset the item is at rest")
(push)
(declare-const d Real)
(assert (= d (offset top_a h_a)))
(assert (not (= (offset (- top_a d) h_a) 0.0)))
(check-sat)
(pop)

; --- 5. A hidden element (display: none) reports top = 0 and height = 0
; wherever it sits in the DOM, breaking the stacked layout: placed after
; visible items, it has offset -vh/2 and would become the "prev" target from
; anywhere. findItemScroll therefore drops zero-height rects, so the checks
; above, which assume visible items, cover every item it considers.
; expect: sat
(echo "5. a hidden element after the items is chosen by prev")
(push)
(assert (> h_a 0.0))
(assert (> (offset top_a h_a) t))
(assert (= top_b 0.0))
(assert (= h_b 0.0))
(assert (< (offset top_b h_b) (- t)))
(assert (< t (/ vh 2.0)))
(check-sat)
(get-value (vh t top_a h_a (offset top_b h_b)))
(pop)
