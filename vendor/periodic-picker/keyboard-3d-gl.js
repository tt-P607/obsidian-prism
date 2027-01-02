/**
 * Obsidian Prism — Pure WebGL2 V12 In-Flow Desk Dock Suite: Heavy CNC Step-Bezel Dual Peripherals
 * (18×7 Main Periodic Monolith + 2×3 Aux Macro Pad), `#0 Orch` Latching Mechanical Toggle Switch,
 * Dynamic Dimmed Blind State, Effort-Scaled Dual-Core Micro-Crystal Field & 1:1 Co-Orbit Engine
 *
 * V12 Architecture Highlights:
 *   1. `#0 Orch` Latching Toggle Switch & Dual-Core Blended Micro-Crystal Field:
 *      - Slot `#0 Orchestrator` acts as a latching mechanical switch (`orchLatched`: `-0.135U` latched travel,
 *        warm purple-gold legend/edge indicator & recessed socket collar glow, never levitating).
 *      - Exactly one active model key levitates globally; when `orchLatched === true`, ~35% of its faceted
 *        micro-crystals blend royal amethyst & amber gold to echo the latched `#0 Orch` toggle.
 *   2. Dynamic Dimmed Blind State (`slotAvailCur` / `auxAvailCur` @ `~14/s` + `lockedShakeAuxIndex`):
 *      - Unsupported keys smoothly dim from high-gloss ceramic into low-contrast matte blind-key finish
 *        while retaining subtle engraved legends, with horizontal damped lock-shake feedback.
 *   3. In-Flow Drawer Frustum Optimization, Waistline Desaturation & Strict `5/10/4/5/1` GPU Budget:
 *      - Tight wedge-aware drawer frustum fills wide horizontal docks cleanly with `0` clipping at any aspect;
 *        recessed waistline lightguide desaturated by ~45% into matte micro-metal until pointer/pulse wake;
 *        strict `5 programs / 10 shaders / 4 VAOs / 5 textures / 1 FBO` & `< 180` frames to `0fps` idle sleep.
 *
 * Contract:
 *   globalThis.__agPrismKeyboard3D = { createKeyboard3DRenderer }
 *   module.exports = { createKeyboard3DRenderer }
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__agPrismKeyboard3D = api;
  }
  if (typeof globalThis === 'object' && globalThis) {
    globalThis.__agPrismKeyboard3D = api;
  }
  if (typeof window === 'object' && window) {
    window.__agPrismPeriodicKeyboard3D = api;
    window.__agPrismKeyboard3D = api;
  }
})(
  typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this,
  function (moduleRoot) {
    'use strict';


    /* @periodic-gl:top */

    /* ============================================================================
     * 8. WebGL2 3D 渲染器工厂（双外设合批阴影 + 5/10/4/5/1 极简 GPU 预算 + 0fps 休眠）
     * ============================================================================ */
    function createKeyboard3DRenderer(options) {
      /* @periodic-gl:renderer */

      return {
        setState: setState,
        setPaused: setPaused,
        cancelAnimLoop: cancelAnimLoop,
        isContextLost: isContextLost,
        setHardwareState: setHardwareState,
        triggerControlPress: triggerControlPress,
        rotateKnobStep: rotateKnobStep,
        triggerBlindKeyPress: triggerBlindKeyPress,
        setPointerClient: setPointerClient,
        setPointerNorm: setPointerNorm,
        setChassisOrbit: setChassisOrbit,
        addChassisOrbitDelta: addChassisOrbitDelta,
        dragChassisOrbitDelta: dragChassisOrbitDelta,
        endChassisOrbitDrag: endChassisOrbitDrag,
        flingChassisOrbit: flingChassisOrbit,
        resetChassisOrbit: resetChassisOrbit,
        getChassisOrbit: getChassisOrbit,
        triggerIntroWake: triggerIntroWake,
        triggerWaveRipple: triggerWaveRipple,
        triggerEnergyPulse: triggerEnergyPulse,
        showSessionSyncedBadge: showSessionSyncedBadge,
        releaseCaches: releaseCaches,
        getPerfStats: getPerfStats,
        pick: pick,
        getInteractiveProjectedRects: getInteractiveProjectedRects,
        syncCanvasBounds: syncCanvasBounds,
        resize: resize,
        step: step,
        isIdle: isIdle,
        getRendererMode: getRendererMode,
        dispose: dispose,
      };
    }

    return {
      createKeyboard3DRenderer: createKeyboard3DRenderer,
      evictLegendAtlasCache: evictLegendAtlasCache,
    };
  }
);
