// Minimal binary Silk UI wire encoder matching `lib/gfx/modules/motion/src/ui_wire.silk`.
const OP_CREATE = 1;
const OP_APPEND = 2;
const OP_ROOT = 4;
const OP_SET_TEXT = 5;
const OP_STYLE = 7;
const OP_ATTRIBUTE = 9;
const OP_FONT_FAMILY = 16;
const OP_STYLE_SHEET = 27;
const OP_SURFACE = 33;

const TAG_TEXT = 2;
const NODE_KIND_BOX = 0;
const NODE_KIND_TEXT = 1;
const NODE_KIND_CANVAS = 5;

/** Style state codes accepted by `setStyle(id, css, styleState)`. */
export const UI_STYLE_STATE = {
  BASE: 0,
  HOVER: 1,
  ACTIVE: 2,
  FOCUS: 3,
  FOCUS_VISIBLE: 4,
  STARTING: 5,
};

const utf8Encoder = new TextEncoder();

export class UiWireBuilder {
  #parts = [];
  #byteLength = 0;

  #pushBytes(bytes) {
    this.#parts.push(bytes);
    this.#byteLength += bytes.byteLength;
  }

  #pushU8(v) {
    this.#pushBytes(new Uint8Array([v & 0xff]));
  }

  #pushU32(v) {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setUint32(0, v >>> 0, true);
    this.#pushBytes(buf);
  }

  #pushStr(text) {
    const encoded = utf8Encoder.encode(text);
    this.#pushU32(encoded.byteLength);
    this.#pushBytes(encoded);
  }

  createBox(id) {
    this.#pushU8(OP_CREATE);
    this.#pushU32(id);
    this.#pushU32(NODE_KIND_BOX);
    return this;
  }

  createText(id) {
    this.#pushU8(OP_CREATE);
    this.#pushU32(id);
    this.#pushU32(NODE_KIND_TEXT);
    return this;
  }

  createCanvas(id) {
    this.#pushU8(OP_CREATE);
    this.#pushU32(id);
    this.#pushU32(NODE_KIND_CANVAS);
    return this;
  }

  setCanvasSurface(id, surfaceId, width, height, opaque = true) {
    this.#pushU8(OP_SURFACE);
    this.#pushU32(id);
    this.#pushU32(surfaceId);
    this.#pushU32(width);
    this.#pushU32(height);
    this.#pushU8(opaque ? 1 : 0);
    return this;
  }

  setRoot(id) {
    this.#pushU8(OP_ROOT);
    this.#pushU32(id);
    return this;
  }

  append(parentId, childId) {
    this.#pushU8(OP_APPEND);
    this.#pushU32(parentId);
    this.#pushU32(childId);
    return this;
  }

  setText(id, text) {
    this.#pushU8(OP_SET_TEXT);
    this.#pushU32(id);
    this.#pushStr(text);
    return this;
  }

  /** Sets CSS declarations for `id` under `styleState` (`0=base, 1=hover, 2=active, 3=focus`). */
  setStyle(id, css, styleState = 0) {
    this.#pushU8(OP_STYLE);
    this.#pushU32(id);
    this.#pushU32(styleState);
    this.#pushStr(css);
    return this;
  }

  setFontFamily(id, familyList) {
    this.#pushU8(OP_FONT_FAMILY);
    this.#pushU32(id);
    this.#pushStr(familyList);
    return this;
  }

  /** Creates a container box + child text node and appends the label box to `parentId`. */
  addLabel(parentId, boxId, textId, text, boxCss = '', textCss = '', family = '') {
    this.createBox(boxId);
    const inheritedCss = textCss ? textCss.replace(/pointer-events\s*:\s*none\s*;?/gi, '').trim() : '';
    const mergedBoxCss = [inheritedCss, boxCss].filter(Boolean).join(' ');
    if (mergedBoxCss) this.setStyle(boxId, mergedBoxCss);
    if (family) this.setFontFamily(boxId, family);
    this.createText(textId).setText(textId, text);
    if (family) this.setFontFamily(textId, family);
    if (textCss) this.setStyle(textId, textCss);
    this.append(boxId, textId).append(parentId, boxId);
    return this;
  }

  /** Sets the element class list (`className`) on node `id`. */
  setClassName(id, className) {
    this.#pushU8(OP_ATTRIBUTE);
    this.#pushU32(id);
    this.#pushStr('className');
    this.#pushU8(TAG_TEXT);
    this.#pushStr(className);
    return this;
  }

  /** Adopts a raw CSS stylesheet string under `sheetId` (`1 <= sheetId < 2^31`). */
  adoptCss(sheetId, cssText) {
    this.#pushU8(OP_STYLE_SHEET);
    this.#pushU32(4);
    this.#pushU32(sheetId);
    this.#pushStr(cssText);
    return this;
  }

  /** Replaces a previously adopted raw CSS stylesheet under `sheetId`. */
  replaceCss(sheetId, cssText) {
    this.#pushU8(OP_STYLE_SHEET);
    this.#pushU32(5);
    this.#pushU32(sheetId);
    this.#pushStr(cssText);
    return this;
  }

  /** Creates an inline styled span box + child text node and appends it to `parentId`. */
  addInlineSpan(parentId, boxId, textId, text, css = '', family = '') {
    this.createBox(boxId);
    const spanCss = css ? `display: inline; ${css}` : 'display: inline;';
    this.setStyle(boxId, spanCss);
    if (family) this.setFontFamily(boxId, family);
    this.createText(textId).setText(textId, text).append(boxId, textId).append(parentId, boxId);
    return this;
  }

  finish() {
    const out = new Uint8Array(this.#byteLength);
    let offset = 0;
    for (const part of this.#parts) {
      out.set(part, offset);
      offset += part.byteLength;
    }
    return out;
  }
}
