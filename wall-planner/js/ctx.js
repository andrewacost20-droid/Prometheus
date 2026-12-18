// Shared app state and hooks, so modules can talk without import cycles at load.
export const S = {
  ready: false,
  wallId: null,
  view: 'flat',        // 'flat' | 'room'
  sel: new Set(),      // selected piece / furniture ids
  multi: false,        // "select several" mode (touch)
  snap: true,
  showPhoto: true,
  fine: false,         // fine nudge (1/8")
  lockAspect: true,
  dragging: false,
  guides: [],
  live: null,          // live measurement label {x, y, text}
};
export const hooks = { render() {}, toast() {}, openSheet() {}, closeSheet() {} };
