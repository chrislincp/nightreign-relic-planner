(module
  ;; Two adjacent 32 KiB windows, reused for one synchronous comparison.
  (memory (export "memory") 1 1)
  (func (export "firstDifference") (param $size i32) (result i32)
    (local $i i32)
    (block $tail
      (loop $words
        (br_if $tail (i32.gt_u (i32.add (local.get $i) (i32.const 8)) (local.get $size)))
        (br_if $tail (i64.ne (i64.load (local.get $i)) (i64.load offset=32768 (local.get $i))))
        (local.set $i (i32.add (local.get $i) (i32.const 8)))
        (br $words)))
    (loop $bytes
      (if (i32.ge_u (local.get $i) (local.get $size)) (then (return (i32.const -1))))
      (if (i32.ne (i32.load8_u (local.get $i)) (i32.load8_u offset=32768 (local.get $i)))
        (then (return (local.get $i))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $bytes))
    (unreachable)))
