# SVG implementation limitations

Current workspace toolchain: Silk `0.1.0-dev.104+84d13749844f`. No compiler or stdlib patches.
This file records open stdlib gaps and integration boundaries, not the unimplemented SVG coverage
listed in [SPECIFICATIONS.md](SPECIFICATIONS.md).

Earlier compiler and stdlib limitations (git dependencies [#2558](https://github.com/silk-lang/silk/issues/2558),
floating-point math [#2539](https://github.com/silk-lang/silk/issues/2539), checked DEFLATE output bounds
[#2565](https://github.com/silk-lang/silk/issues/2565), stdlib XML parser [#2563](https://github.com/silk-lang/silk/issues/2563),
empty borrowed `Option` lifetime diagnostics [#2580](https://github.com/silk-lang/silk/issues/2580), and `f64.NAN`
[#2621](https://github.com/silk-lang/silk/issues/2621)) have been resolved and their workarounds removed.

## Open stdlib API gaps (owned by workspace packages)

These general-purpose web/media capabilities have open upstream stdlib requests and are currently
provided by reusable packages in this workspace:

- **PNG codec** ([silk-lang/silk#2564](https://github.com/silk-lang/silk/issues/2564)):
  `graphics-codec` (`lib/graphics/modules/codec`) owns PNG framing, sample conversion, scanline
  filters, and Adam7/APNG first-frame decoding; DEFLATE/zlib and checksums come from stdlib.
  Decoding accepts at most 256 MiB of input and 64 Mi-pixels, caps inflation at the exact
  scanline byte count, caps ICC extraction at 16 MiB, and rejects malformed input atomically.
- **JPEG codec** ([silk-lang/silk#2617](https://github.com/silk-lang/silk/issues/2617)):
  `graphics-codec` (`lib/graphics/modules/codec`) owns bounded baseline and progressive JPEG
  marker, metadata, and entropy decoding, with no SVG-specific types in its API.
- **CSS syntax, selectors, and cascade** ([silk-lang/silk#2577](https://github.com/silk-lang/silk/issues/2577)):
  `css-style` (`lib/css/modules/style`) owns tokenization, component-value/rule/declaration
  parsing, selector matching/specificity, cascade, custom properties, and conditional rules.
  SVG property definitions and computed-value projection remain in `svg`.
- **WHATWG URL and IDNA semantics** ([silk-lang/silk#2578](https://github.com/silk-lang/silk/issues/2578)):
  `silk.uri` is RFC 3986 (it rejects raw non-ASCII and does not apply WHATWG normalization or
  default-port rules). `lib/svg/modules/src/url*.silk` owns WHATWG parsing, base resolution,
  serialization, IDNA mapping, and Punycode, reusing `silk.text` normalization/properties.
  SVG resource authorization stays local.
- **WHATWG legacy character encodings** ([silk-lang/silk#2579](https://github.com/silk-lang/silk/issues/2579)):
  `css-style` (`lib/css/modules/style/src/encoding*.silk`) owns WHATWG Encoding Standard label
  lookup, pinned decoding tables, and bounded replacement decoding. Stylesheet protocol/`@charset`/
  environment fallback selection remains in the stylesheet adapter.

## Vector integration limits

`graphics-vector` (`lib/graphics/modules/vector`) owns curve approximation, source-curvature
stroking, and projective geometry. There is no second local rasterizer.

- The executor validates finite path/transform intermediates before vector's `f32` coverage
  boundary. Unrepresentable geometry returns `InvalidGeometry` rather than reaching an unchecked
  conversion.
- `fillPolylines` copies the checked flattened lines into vector's scratch. Removing this extra
  list/copy requires a checked borrowed-line upstream API.
- Isolated surfaces currently cover the full viewport. The aggregate 64M-pixel ceiling prevents
  nested opacity from multiplying allocations without bound; tighter, offset layers require the
  later clipping/compositing integration.
- `crispEdges` and `optimizeSpeed` select vector's binary coverage before paint application. Paint
  alpha and compositing stay unchanged; output alpha is never thresholded. `geometricPrecision`
  uses the tighter curve-flattening budget.
- Perspective uses checked upstream homogeneous clipping and source-space strokes. Numeric,
  subdivision, and work limits return `InvalidGeometry`; they never trigger an affine
  approximation or coordinate saturation.
- An unclipped projective reference box can be unbounded at the eye plane. Such a box cannot be
  represented by the finite `Rect` API and fails explicitly; replacing it with viewport bounds
  would change `transform-box` semantics.
- The approved 3D profile flattens planes and retains each boundary's positive-`w` domain. It does
  not retain `preserve-3d` rendering contexts or perform 3D depth sorting; this is a profile
  choice, not SVG property inapplicability.
