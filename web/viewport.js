/* Native IME measurements are authoritative; browser visualViewport is the fallback. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root?.document) root.BookbagViewport = api.install(root);
})(typeof window === 'object' ? window : null, function () {
  const positive = n => Number.isFinite(Number(n)) && Number(n) > 0;
  function measure(input) {
    const scale = positive(input.scale) ? Number(input.scale) : 1;
    if (positive(input.native?.height)) {
      return { height: Number(input.native.height) / scale, top: 0,
        keyboardVisible: !!input.native.keyboardVisible,
        fullHeight: Number(input.native.fullHeight) || Number(input.native.height) };
    }
    const sizes = [input.innerHeight, input.visualHeight].filter(positive).map(Number);
    const height = sizes.length ? Math.min(...sizes) : 1;
    return { height, top: Math.max(0, Number(input.visualTop) || 0),
      keyboardVisible: !!input.editable && Math.abs(scale - 1) < .05 && Number(input.baselineHeight) - height > 100,
      fullHeight: Number(input.baselineHeight) || height };
  }
  function scrollDelta({ fieldTop, fieldBottom, labelTop, viewportTop, viewportBottom }) {
    const top = viewportTop + 12, bottom = viewportBottom - 12;
    const targetTop = Math.min(fieldTop, Number.isFinite(labelTop) ? labelTop : fieldTop);
    if (fieldBottom - targetTop > bottom - top) return fieldTop - top;
    if (fieldBottom > bottom) return fieldBottom - bottom;
    if (targetTop < top) return targetTop - top;
    return 0;
  }
  function install(win) {
    const doc = win.document;
    let native = win.BOOKBAG_NATIVE_VIEWPORT || null;
    let baselineHeight = win.innerHeight || doc.documentElement.clientHeight || 1;
    let baselineWidth = win.innerWidth || 0, frame = 0, current;
    const isEditable = el => !!el?.matches?.('textarea,input,[contenteditable="true"]');
    function reveal() {
      frame = 0;
      const field = doc.activeElement, dialogId=field?.id==='highlight-memo'?'highlight-dialog':'chapter-event', dialog=doc.getElementById(dialogId);
      if (!current?.keyboardVisible || !['chapter-event-answer','highlight-memo'].includes(field?.id) || !dialog?.open) return;
      const area = dialog.getBoundingClientRect(), rect = field.getBoundingClientRect();
      const label = field.labels?.[0]?.getBoundingClientRect();
      dialog.scrollTop += scrollDelta({ fieldTop: rect.top, fieldBottom: rect.bottom, labelTop: label?.top,
        viewportTop: Math.max(area.top, current.top), viewportBottom: Math.min(area.bottom, current.top + current.height) });
    }
    function update() {
      const view = win.visualViewport, editable = isEditable(doc.activeElement);
      if (Math.abs((win.innerWidth || 0) - baselineWidth) > 80) {
        baselineHeight = win.innerHeight || baselineHeight;
        baselineWidth = win.innerWidth || 0;
      }
      current = measure({ native, innerHeight: win.innerHeight, visualHeight: view?.height,
        visualTop: view?.offsetTop, scale: view?.scale, editable, baselineHeight });
      if (native?.fullHeight) baselineHeight = native.fullHeight;
      else if (!editable && !current.keyboardVisible) baselineHeight = Math.max(current.height, win.innerHeight || 0);
      const style = doc.documentElement.style;
      style.setProperty('--chat-viewport-height', current.height + 'px');
      style.setProperty('--chat-viewport-top', current.top + 'px');
      doc.body.classList.toggle('keyboard-open', current.keyboardVisible);
      if (!frame) frame = win.requestAnimationFrame(reveal);
      return current;
    }
    win.addEventListener('bookbag:viewport', event => { native = event.detail; update(); });
    win.addEventListener('resize', update);
    win.visualViewport?.addEventListener('resize', update);
    win.visualViewport?.addEventListener('scroll', update);
    doc.addEventListener('focusin', () => {
      if (!current?.keyboardVisible) baselineHeight = Math.max(baselineHeight, win.innerHeight || 0);
      update();
    });
    doc.addEventListener('focusout', update);
    doc.addEventListener('input', event => { if (isEditable(event.target)) update(); });
    return { update, measure, scrollDelta, get state() { return current; } };
  }
  return { measure, scrollDelta, install };
});
