# Standard-library gaps

Current workspace toolchain: Silk `0.1.0-dev.104+84d13749844f`.

Earlier gaps 001 (`wrappingTo*` integer casts), 002 (`silk.io.buffered_output`), 003
(`Slice.viewMut`), 004 (`u64.countOnes`/`leadingZeros`/`trailingZeros`), 006 (`Option<T>: Copy`,
[silk-lang/silk#2434](https://github.com/silk-lang/silk/issues/2434)), 007 (Unicode 18.0.0 in
`silk.text`, [silk-lang/silk#2487](https://github.com/silk-lang/silk/issues/2487)), 008
(`f64` transcendental math, [silk-lang/silk#2539](https://github.com/silk-lang/silk/issues/2539)),
009 (`Encoder.encodedBound`, [silk-lang/silk#2565](https://github.com/silk-lang/silk/issues/2565)),
and 010 XML ([silk-lang/silk#2563](https://github.com/silk-lang/silk/issues/2563)) have all been
resolved in Silk. `font-types` (`cast.silk`) and `font-parse` (`bitpage.silk`) now delegate
directly to `silk.num.*`.

## 005: Platform `f32` trigonometric parity

`silk.num.f32` now provides deterministic pure-Silk `sin`, `cos`, and `tan`, but VARC transform
matrices and COLR metric transforms call platform `sinf`, `cosf`, and `tanf` through the C ABI to
maintain bitwise differential parity with upstream `libm`.

## Open ecosystem stdlib requests (owned by workspace packages)

- **PNG codec** ([silk-lang/silk#2564](https://github.com/silk-lang/silk/issues/2564)):
  owned by `graphics-codec` (`lib/graphics/modules/codec`).
- **Reusable CSS syntax, selectors, and cascade** ([silk-lang/silk#2577](https://github.com/silk-lang/silk/issues/2577)):
  owned by `css-style` (`lib/css/modules/style`).
- **WHATWG URLs and IDNA** ([silk-lang/silk#2578](https://github.com/silk-lang/silk/issues/2578)):
  `silk.uri` is RFC 3986; WHATWG URL/UTS #46 parsing lives in `lib/svg/modules/src/url*.silk`.
- **WHATWG legacy character encodings** ([silk-lang/silk#2579](https://github.com/silk-lang/silk/issues/2579)):
  owned by `css-style` (`lib/css/modules/style/src/encoding*.silk`).
