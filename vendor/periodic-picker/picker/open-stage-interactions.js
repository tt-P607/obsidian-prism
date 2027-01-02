/* Stage pointer, wheel, drag, gesture & hover interaction bindings */
function bindOverlayStageInteractions() {
    /* 阻止容器内指针/悬停事件冒泡泄漏至宿主 document/window（规避宿主 main.js 全页 UpdateLayoutTree 与底层光环误触发） */
    var stopHoverBubbleToHost = function (ev) {
      if (!ev) return;
      if (ev.type === 'mouseout' && !ev.relatedTarget && !ev.toElement) return;
      if (isFn(ev.stopPropagation)) ev.stopPropagation();
    };
    overlayEl.addEventListener('pointerover', stopHoverBubbleToHost);
    overlayEl.addEventListener('pointerout', stopHoverBubbleToHost);
    overlayEl.addEventListener('mouseover', stopHoverBubbleToHost);
    overlayEl.addEventListener('mouseout', stopHoverBubbleToHost);

    /* Capture-phase post-drag click guard */
    overlayEl.addEventListener(
      'click',
      function (ev) {
        if (suppressPostDragClickUntil > 0) {
          var blockClick = !isTargetInBentoOrHud(ev && ev.target) && readClockMs() <= suppressPostDragClickUntil;
          suppressPostDragClickUntil = 0;
          if (blockClick) {
            if (ev && isFn(ev.preventDefault)) ev.preventDefault();
            if (ev && isFn(ev.stopPropagation)) ev.stopPropagation();
            if (ev && isFn(ev.stopImmediatePropagation)) ev.stopImmediatePropagation();
            return;
          }
        }
      },
      true
    );

  /* Rotary knob effort wheel + 2x3 Aux Pad page scroll wheel */
  overlayEl.addEventListener('wheel', function (ev) {
    if (!overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing || !ev) return;
    var wx = Number(ev.clientX) || 0;
    var wy = Number(ev.clientY) || 0;
    var deltaY = Number(ev.deltaY) || 0;
    if (!deltaY) return;

    var hitWheel = activeRenderer && isFn(activeRenderer.pick) ? activeRenderer.pick(wx, wy) : null;
    if (hitWheel && hitWheel.kind === 'control' && resolvePickedControlAction(hitWheel) === 'mute') {
      if (isFn(ev.preventDefault)) ev.preventDefault();
      if (isFn(ev.stopPropagation)) ev.stopPropagation();
      stepActiveEffortByDelta(deltaY < 0 ? 1 : -1);
      return;
    }
    if (auxPageCount > 1) {
      var overAuxPager = Boolean(
        bentoRefs && bentoRefs.auxPager && ev.target && isFn(bentoRefs.auxPager.contains) && bentoRefs.auxPager.contains(ev.target)
      );
      var overAuxPad = Boolean((hitWheel && hitWheel.kind === 'aux-key') || overAuxPager || isPointInAuxPadRegion(wx, wy));
      if (overAuxPad) {
        if (isFn(ev.preventDefault)) ev.preventDefault();
        if (isFn(ev.stopPropagation)) ev.stopPropagation();
        var nowWheelMs = readClockMs();
        if (nowWheelMs - lastAuxWheelMs >= AUX_WHEEL_THROTTLE_MS) {
          lastAuxWheelMs = nowWheelMs;
          var dirPage = deltaY > 0 ? 1 : -1;
          setAuxPageAction((activeAuxPage + dirPage + auxPageCount) % auxPageCount);
        }
      }
    }
  });

  overlayEl.addEventListener('click', function (ev) {
    if (stageMode === 'fullscreen' && (ev.target === overlayEl || (deskmatEl && ev.target === deskmatEl))) {
      confirmAndClose();
    }
  });

  var releasePressVisuals = function () {
    if (!overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing) return;
    if (pressedZ !== null || pressedAuxIndex !== null || pressedEffort !== null || pressedBtn !== null) {
      pressedZ = null;
      pressedAuxIndex = null;
      pressedEffort = null;
      pressedBtn = null;
      syncSceneAndDom(true);
    }
  };

  overlayEl.addEventListener('pointerdown', function (ev) {
    if (!overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing || !ev || ev.button !== 0) return;
    cancelPendingPointerMoveRaf();
    suppressPostDragClickUntil = 0;
    if (isTargetInBentoOrHud(ev.target)) return;

    if (compactExpanded) {
      compactExpanded = false;
      syncDockCompactState();
    }

    var sx = Number(ev.clientX) || 0;
    var sy = Number(ev.clientY) || 0;
    var nowTs = readClockMs();
    pointerDownOutside = false;
    if (!isOrbitDragging && nowTs - lastBoundsSyncMs > 120) {
      lastBoundsSyncMs = nowTs;
      refreshCachedLayoutRects();
    }

    var hit = activeRenderer && isFn(activeRenderer.pick) ? activeRenderer.pick(sx, sy) : null;
    var targetEffAttr =
      ev.target && isFn(ev.target.getAttribute) ? ev.target.getAttribute('data-ag-pp-effort') : null;
    var curDeckDown = buildCurrentDeckPayload(resolveCurrentLang());
    var isAvailInspected = Boolean(
      curDeckDown.deckInfo && curDeckDown.deckInfo.isAvailable && curDeckDown.deckInfo.levels && curDeckDown.deckInfo.levels.length > 1
    );
    var inSliderBand =
      isAvailInspected && Boolean((hit && hit.kind === 'effort') || targetEffAttr || isPointInEffortSliderBand(sx, sy));

    if (inSliderBand) {
      var startSliderRes = resolveEffortAlongSlider(sx, sy);
      var startEffort = (hit && hit.kind === 'effort' && hit.effort) || targetEffAttr || startSliderRes.effort || null;
      gestureState = {
        active: true,
        pointerId: ev.pointerId,
        kind: 'slider',
        scrubbing: false,
        inspectKind: curDeckDown.inspectKind,
        inspectZ: curDeckDown.slot ? curDeckDown.slot.z : resolveInspectedElementZ(),
        inspectGlobalAuxIndex: curDeckDown.globalAuxIndex,
        startEffort: startEffort,
        startX: sx,
        startY: sy,
        lastX: sx,
        lastY: sy,
        samples: [],
      };
      if (startEffort) {
        hoveredEffort = startEffort;
        pressedEffort = startEffort;
        playSound('down');
        syncSceneAndDom(true);
      }
      return;
    }

    if (hit && hit.kind === 'control' && resolvePickedControlAction(hit) === 'mute') {
      hoveredBtn = 'mute';
      pressedBtn = 'mute';
      gestureState = {
        active: true,
        pointerId: ev.pointerId,
        kind: 'knob',
        rotated: false,
        accumPx: 0,
        startX: sx,
        startY: sy,
        lastX: sx,
        lastY: sy,
        samples: [],
      };
      playSound('down');
      syncSceneAndDom(true);
      return;
    }

    gestureState = {
      active: true,
      pointerId: ev.pointerId,
      kind: 'orbit',
      isOrbitDragging: false,
      drawerDragSuppressed: false,
      startX: sx,
      startY: sy,
      lastX: sx,
      lastY: sy,
      samples: [{ x: sx, y: sy, t: nowTs }],
    };

    if (!hit) {
      pointerDownOutside = stageMode === 'fullscreen';
      return;
    }
    if (hit.kind === 'aux-key') {
      pressedAuxIndex = hit.auxIndex !== undefined ? hit.auxIndex : hit.slotIndex;
      playSound('down');
      syncSceneAndDom(true);
    } else if (hit.kind === 'key') {
      pressedZ = hit.slotZ || hit.z;
      playSound('down');
      syncSceneAndDom(true);
    } else if (hit.kind === 'control') {
      var downCtrl = resolvePickedControlAction(hit);
      hoveredBtn = downCtrl;
      pressedBtn = downCtrl;
      playSound('down');
      syncSceneAndDom(true);
    }
  });

  overlayEl.addEventListener('pointermove', function (ev) {
    if (ev && isFn(ev.stopPropagation)) ev.stopPropagation();
    if (!overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing || isHostPaused || !ev) return;
    var cx = Number(ev.clientX) || 0;
    var cy = Number(ev.clientY) || 0;

    /* Active drag gestures (knob / effort slider / fullscreen 3D orbit) run immediately for 1:1 tracking */
    if (gestureState && gestureState.active) {
      var nowTs = readClockMs();
      var distFromStart = Math.hypot(cx - gestureState.startX, cy - gestureState.startY);

      if (gestureState.kind === 'knob') {
        var kDx = cx - gestureState.lastX;
        var kDy = gestureState.lastY - cy;
        gestureState.lastX = cx;
        gestureState.lastY = cy;
        if (distFromStart > ORBIT_DRAG_THRESHOLD_PX) {
          gestureState.dragged = true;
          overlayEl.setAttribute('data-effort-dragging', '1');
          try {
            if (isFn(overlayEl.setPointerCapture) && ev.pointerId !== undefined) overlayEl.setPointerCapture(ev.pointerId);
          } catch (e) {}
        }
        gestureState.accumPx += Math.abs(kDx) >= Math.abs(kDy) ? kDx : kDy;
        if (Math.abs(gestureState.accumPx) >= 16) {
          var kSteps = Math.trunc(gestureState.accumPx / 16);
          gestureState.accumPx -= kSteps * 16;
          gestureState.rotated = true;
          gestureState.dragged = true;
          stepActiveEffortByDelta(Math.max(-4, Math.min(4, kSteps)));
        }
        return;
      }
      if (gestureState.kind === 'slider') {
        if (!gestureState.scrubbing && distFromStart > SLIDER_SCRUB_THRESHOLD_PX) {
          gestureState.scrubbing = true;
          overlayEl.setAttribute('data-effort-dragging', '1');
          try {
            if (isFn(overlayEl.setPointerCapture) && ev.pointerId !== undefined) overlayEl.setPointerCapture(ev.pointerId);
          } catch (e2) {}
        }
        if (gestureState.scrubbing) {
          var sliderHit = resolveEffortAlongSlider(cx, cy);
          dragEffortProgress = sliderHit.progress;
          var scrubEffort = sliderHit.effort;
          if (scrubEffort) {
            hoveredEffort = scrubEffort;
            pressedEffort = scrubEffort;
          }
          if (gestureState.inspectKind === 'aux' && gestureState.inspectGlobalAuxIndex !== null && gestureState.inspectGlobalAuxIndex !== undefined) {
            var auxSlotCur = effectiveAuxAll[gestureState.inspectGlobalAuxIndex];
            var curAuxLvl = resolveLevelForAuxWithMemory(auxSlotCur, gestureState.inspectGlobalAuxIndex, '');
            var curAuxEff = curAuxLvl ? curAuxLvl.effort : '';
            if (scrubEffort && scrubEffort !== curAuxEff) {
              handleAuxEffortSelect(gestureState.inspectGlobalAuxIndex, scrubEffort);
            } else {
              syncSceneAndDom(true);
            }
          } else {
            var curEff = getActiveEffortForElement(gestureState.inspectZ);
            if (scrubEffort && scrubEffort !== curEff) handleEffortSelect(scrubEffort, gestureState.inspectZ);
            else syncSceneAndDom(true);
          }
          gestureState.lastX = cx;
          gestureState.lastY = cy;
          return;
        }
      } else if (gestureState.kind === 'orbit') {
        if (stageMode !== 'fullscreen') {
          if (distFromStart > ORBIT_DRAG_THRESHOLD_PX && !gestureState.drawerDragSuppressed) {
            gestureState.drawerDragSuppressed = true;
            pointerDownOutside = false;
            cancelBlindDwellTimer();
            releasePressVisuals();
          }
          gestureState.lastX = cx;
          gestureState.lastY = cy;
          if (gestureState.drawerDragSuppressed) return;
        } else {
          if (!gestureState.isOrbitDragging && distFromStart > ORBIT_DRAG_THRESHOLD_PX) {
            gestureState.isOrbitDragging = true;
            isOrbitDragging = true;
            pointerDownOutside = false;
            cancelBlindDwellTimer();
            cancelPendingPointerMoveRaf();
            clearLocalRimGlow();
            if (
              hoveredZ !== null || hoveredAuxIndex !== null || inspectedBlindZ !== null || inspectedBlindAuxIndex !== null ||
              pressedZ !== null || pressedAuxIndex !== null || pressedEffort !== null || pressedBtn !== null
            ) {
              hoveredZ = null;
              hoveredAuxIndex = null;
              inspectedBlindZ = null;
              inspectedBlindAuxIndex = null;
              pressedZ = null;
              pressedAuxIndex = null;
              pressedEffort = null;
              pressedBtn = null;
              syncSceneAndDom(true);
            }
            overlayEl.setAttribute('data-orbit-dragging', '1');
            try {
              if (typeof overlayEl.setPointerCapture === 'function' && ev.pointerId !== undefined) overlayEl.setPointerCapture(ev.pointerId);
            } catch (e3) {}
            var ux = (cx - gestureState.startX) / distFromStart;
            var uy = (cy - gestureState.startY) / distFromStart;
            gestureState.lastX = gestureState.startX + ux * ORBIT_DRAG_THRESHOLD_PX;
            gestureState.lastY = gestureState.startY + uy * ORBIT_DRAG_THRESHOLD_PX;
            gestureState.samples = [{ x: gestureState.lastX, y: gestureState.lastY, t: nowTs }];
          }
          if (gestureState.isOrbitDragging) {
            var stepDx = cx - gestureState.lastX;
            var stepDy = cy - gestureState.lastY;
            gestureState.lastX = cx;
            gestureState.lastY = cy;
            pushOrbitSample(gestureState.samples, cx, cy, nowTs);
            var dPitch = stepDy * ORBIT_PITCH_RAD_PER_PX;
            var dYaw = stepDx * ORBIT_YAW_RAD_PER_PX;
            if (activeRenderer) {
              if (!bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.dragChassisOrbitDelta === 'function') {
                try {
                  if (!pendingServoOrbit) {
                    var baseO = getChassisOrbitSafe();
                    pendingServoOrbit = { pitch: baseO.pitch, yaw: baseO.yaw };
                  }
                  pendingServoOrbit.pitch = Math.max(-0.6283, Math.min(0.6632, pendingServoOrbit.pitch + dPitch));
                  pendingServoOrbit.yaw = Math.max(-0.7854, Math.min(0.7854, pendingServoOrbit.yaw + dYaw));
                  activeRenderer.dragChassisOrbitDelta(dPitch, dYaw);
                  startOrbitFollowSync();
                } catch (e4) {}
              } else if (typeof activeRenderer.addChassisOrbitDelta === 'function') {
                try { activeRenderer.addChassisOrbitDelta(dPitch, dYaw); } catch (e5) {}
              }
            }
            syncOrbitParallaxAndHud();
            return;
          }
          gestureState.lastX = cx;
          gestureState.lastY = cy;
          pushOrbitSample(gestureState.samples, cx, cy, nowTs);
        }
      }
    }

    /* High-refresh hover path (120-300Hz): coalesce CSS rim vars + 96-keycap raycast pick to 1 rAF/frame */
    queueCoalescedPointerMove(cx, cy, ev.target, true);
  });

  function finishActiveGesture(ev, isCancel) {
    if (!overlayEl || isDestroyed) return;
    if (gestureState && gestureState.active) {
      var gs = gestureState;
      gestureState = null;
      try {
        if (typeof overlayEl.releasePointerCapture === 'function' && gs.pointerId !== undefined) {
          overlayEl.releasePointerCapture(gs.pointerId);
        }
      } catch (e) {}

      if (gs.kind === 'orbit' && gs.drawerDragSuppressed) {
        suppressPostDragClickUntil = readClockMs() + POST_DRAG_SUPPRESS_MS;
      } else if (gs.kind === 'orbit' && gs.isOrbitDragging) {
        isOrbitDragging = false;
        overlayEl.removeAttribute('data-orbit-dragging');
        suppressPostDragClickUntil = readClockMs() + POST_DRAG_SUPPRESS_MS;
        var endX = ev && ev.clientX !== undefined ? Number(ev.clientX) || gs.lastX : gs.lastX;
        var endY = ev && ev.clientY !== undefined ? Number(ev.clientY) || gs.lastY : gs.lastY;
        var fling =
          !isCancel && !isConfirmClosing && !isDrawerClosing && !bentoUi.isReducedMotion(doc, root)
            ? computeOrbitFlingVelocity(gs.samples, endX, endY, readClockMs())
            : { velPitch: 0, velYaw: 0 };

        var needsAsyncSettleSync = false;
        if (activeRenderer) {
          if (typeof activeRenderer.endChassisOrbitDrag === 'function') {
            try { activeRenderer.endChassisOrbitDrag(fling.velPitch, fling.velYaw); } catch (e2) {}
            if (!isConfirmClosing && !isDrawerClosing && !bentoUi.isReducedMotion(doc, root)) {
              var stillCoasting = typeof activeRenderer.isIdle === 'function' ? !activeRenderer.isIdle() : true;
              if (stillCoasting) {
                needsAsyncSettleSync = true;
                startOrbitFollowSync();
              }
            }
          } else if (!isCancel && !isConfirmClosing && !isDrawerClosing && !bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.flingChassisOrbit === 'function') {
            var fp = fling.velPitch * ORBIT_FALLBACK_FLING_SCALE;
            var fy = fling.velYaw * ORBIT_FALLBACK_FLING_SCALE;
            if (Math.hypot(fp, fy) > 0.025) {
              try {
                activeRenderer.flingChassisOrbit(fp, fy);
                needsAsyncSettleSync = true;
                startOrbitFollowSync();
              } catch (e3) {}
            }
          }
        }
        a11yKeysOk = false;
        if (!needsAsyncSettleSync) syncHitLayerRects(true);
        else syncOrbitParallaxAndHud();
      } else if (gs.kind === 'knob' && (gs.rotated || gs.dragged)) {
        overlayEl.removeAttribute('data-effort-dragging');
        suppressPostDragClickUntil = readClockMs() + POST_DRAG_SUPPRESS_MS;
        if (!isConfirmClosing && !isDrawerClosing) syncSceneAndDom(true);
      } else if (gs.kind === 'slider' && gs.scrubbing) {
        dragEffortProgress = null;
        overlayEl.removeAttribute('data-effort-dragging');
        suppressPostDragClickUntil = readClockMs() + POST_DRAG_SUPPRESS_MS;
        pressedEffort = null;
        if (!isConfirmClosing && !isDrawerClosing) syncSceneAndDom(true);
      }
    }
    releasePressVisuals();
  }

  overlayEl.addEventListener('pointerup', function (ev) { finishActiveGesture(ev, false); });
  overlayEl.addEventListener('pointercancel', function (ev) { finishActiveGesture(ev, true); });

  overlayEl.addEventListener('transitionend', function (ev) {
    if (!overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing) return;
    if (!ev || ev.target === overlayEl) {
      if (ev && ev.propertyName && ev.propertyName !== 'height') return;
      if (drawerTrans) endDrawerTrans();
      else { lastBoundsSyncMs = readClockMs(); refreshCachedLayoutRects(true); syncDockCompactState(); }
    }
  });

  var skipLeave = function () { return !overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing || isOrbitDragging || (gestureState && gestureState.scrubbing); };
  var resetLeavePtr = function (ev) {
    cancelPendingPointerMoveRaf();
    lastPointerClient.x = -9999; lastPointerClient.y = -9999; lastPointerClient.active = false;
    if (ev && ev.relatedTarget && Number.isFinite(Number(ev.clientX)) && Number.isFinite(Number(ev.clientY))) updateDynamicPrismCssVars(ev.clientX, ev.clientY, false);
    else clearLocalRimGlow();
    forwardPointerToRenderer(-9999, -9999, false);
  };
  overlayEl.addEventListener('pointerleave', function (ev) { if (!skipLeave()) { resetLeavePtr(ev); clearStageHoverAndPress(); } });
  stageEl.addEventListener('pointerleave', function (ev) {
    if (skipLeave()) return;
    if (!(ev && ev.relatedTarget && typeof overlayEl.contains === 'function' && overlayEl.contains(ev.relatedTarget))) resetLeavePtr(ev);
    clearStageHoverAndPress();
  });
}
