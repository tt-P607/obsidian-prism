/* ============================================================================
 * 13. 真 3D 射线反投影拾取 pick(clientX, clientY) 与双外设投影矩形导出
 * ============================================================================ */
function pick(clientX, clientY) {
  if (disposed) return null;
  var rect = readCanvasCssRect(false);
  var rw = rect.width > 1 ? rect.width : cssWidth;
  var rh = rect.height > 1 ? rect.height : cssHeight;
  if (rw > 80 && rh > 60 && (Math.abs(rw - cssWidth) > 0.01 || Math.abs(rh - cssHeight) > 0.01)) {
    cssWidth = rw;
    cssHeight = rh;
    updateTransforms();
  }
  var lx = clientX - rect.left;
  var ly = clientY - rect.top;
  if (lx < 0 || ly < 0 || lx > rw || ly > rh) return null;

  var ndcX = (lx / rw) * 2.0 - 1.0;
  var ndcY = 1.0 - (ly / rh) * 2.0;

  var ivp = invViewProjMat;
  var nearX = ivp[0] * ndcX + ivp[4] * ndcY - ivp[8] + ivp[12];
  var nearY = ivp[1] * ndcX + ivp[5] * ndcY - ivp[9] + ivp[13];
  var nearZ = ivp[2] * ndcX + ivp[6] * ndcY - ivp[10] + ivp[14];
  var nearW = ivp[3] * ndcX + ivp[7] * ndcY - ivp[11] + ivp[15];

  var farX = ivp[0] * ndcX + ivp[4] * ndcY + ivp[8] + ivp[12];
  var farY = ivp[1] * ndcX + ivp[5] * ndcY + ivp[9] + ivp[13];
  var farZ = ivp[2] * ndcX + ivp[6] * ndcY + ivp[10] + ivp[14];
  var farW = ivp[3] * ndcX + ivp[7] * ndcY + ivp[11] + ivp[15];

  if (Math.abs(nearW) < 1e-7 || Math.abs(farW) < 1e-7) return null;

  var oxW = nearX / nearW, oyW = nearY / nearW, ozW = nearZ / nearW;
  var dxW = farX / farW - oxW, dyW = farY / farW - oyW, dzW = farZ / farW - ozW;
  var lenW = Math.sqrt(dxW * dxW + dyW * dyW + dzW * dzW) || 1;
  dxW /= lenW; dyW /= lenW; dzW /= lenW;

  var icm = invChassisMat;
  var rox = icm[0] * oxW + icm[4] * oyW + icm[8] * ozW + icm[12];
  var roy = icm[1] * oxW + icm[5] * oyW + icm[9] * ozW + icm[13];
  var roz = icm[2] * oxW + icm[6] * oyW + icm[10] * ozW + icm[14];
  var rdx = icm[0] * dxW + icm[4] * dyW + icm[8] * dzW;
  var rdy = icm[1] * dxW + icm[5] * dyW + icm[9] * dzW;
  var rdz = icm[2] * dxW + icm[6] * dyW + icm[10] * dzW;
  var rLen = Math.sqrt(rdx * rdx + rdy * rdy + rdz * rdz) || 1;
  rdx /= rLen; rdy /= rLen; rdz /= rLen;

  var bestHit = null;
  var bestT = Infinity;
  var bestHitKind = null;
  var bestHitIdx = -1;

  var midH = CAP_HEIGHT * 0.50;
  var topHitHalf = CAP_TOP_HALF + 0.032;
  var botHitHalf = CAP_BASE_HALF * 0.96;
  var capMaxY = CAP_HEIGHT + 0.015;
  var keyZoneTopY = CAP_Y_BASE + EFFORT_TIER_LIFTS[3] + 1.25;
  var chM = chassisMat;
  var invRdx = Math.abs(rdx) >= 1e-8 ? 1.0 / rdx : 0;
  var invRdy = Math.abs(rdy) >= 1e-8 ? 1.0 / rdy : 0;
  var invRdz = Math.abs(rdz) >= 1e-8 ? 1.0 / rdz : 0;

  function checkMainKeySlotFast(i) {
    var lm = keyLocalMats[i];
    var lmx = lm[12], lmy = lm[13], lmz = lm[14];
    var bMinX = lmx - 0.85, bMaxX = lmx + 0.85;
    var bMinY = lmy - 0.36, bMaxY = lmy + 0.98;
    var bMinZ = lmz - 0.85, bMaxZ = lmz + 0.85;
    var tmin = -Infinity, tmax = Infinity;
    if (invRdx === 0) {
      if (rox < bMinX || rox > bMaxX) return;
    } else {
      var tx1 = (bMinX - rox) * invRdx, tx2 = (bMaxX - rox) * invRdx;
      if (tx1 > tx2) { var ttmp = tx1; tx1 = tx2; tx2 = ttmp; }
      if (tx1 > tmin) tmin = tx1;
      if (tx2 < tmax) tmax = tx2;
      if (tmin > tmax) return;
    }
    if (invRdy === 0) {
      if (roy < bMinY || roy > bMaxY) return;
    } else {
      var ty1 = (bMinY - roy) * invRdy, ty2 = (bMaxY - roy) * invRdy;
      if (ty1 > ty2) { var ttmp2 = ty1; ty1 = ty2; ty2 = ttmp2; }
      if (ty1 > tmin) tmin = ty1;
      if (ty2 < tmax) tmax = ty2;
      if (tmin > tmax) return;
    }
    if (invRdz === 0) {
      if (roz < bMinZ || roz > bMaxZ) return;
    } else {
      var tz1 = (bMinZ - roz) * invRdz, tz2 = (bMaxZ - roz) * invRdz;
      if (tz1 > tz2) { var ttmp3 = tz1; tz1 = tz2; tz2 = ttmp3; }
      if (tz1 > tmin) tmin = tz1;
      if (tz2 < tmax) tmax = tz2;
      if (tmin > tmax) return;
    }
    if (tmax < 0) return;
    var tBroad = tmin >= 0 ? tmin : tmax;
    if (tBroad > bestT) return;

    var invCap = keyLocalInvMats[i];
    if (!keyLocalInvValid[i]) {
      if (!mat4Invert(invCap, lm)) return;
      keyLocalInvValid[i] = 1;
    }

    var oCx = invCap[0] * rox + invCap[4] * roy + invCap[8] * roz + invCap[12];
    var oCy = invCap[1] * rox + invCap[5] * roy + invCap[9] * roz + invCap[13];
    var oCz = invCap[2] * rox + invCap[6] * roy + invCap[10] * roz + invCap[14];
    var dCx = invCap[0] * rdx + invCap[4] * rdy + invCap[8] * rdz;
    var dCy = invCap[1] * rdx + invCap[5] * rdy + invCap[9] * rdz;
    var dCz = invCap[2] * rdx + invCap[6] * rdy + invCap[10] * rdz;
    var dCLen = Math.sqrt(dCx * dCx + dCy * dCy + dCz * dCz) || 1;
    dCx /= dCLen; dCy /= dCLen; dCz /= dCLen;

    var tTopL = intersectRayAABB(
      oCx, oCy, oCz, dCx, dCy, dCz,
      -topHitHalf, midH, -topHitHalf - 0.025,
      topHitHalf, capMaxY, topHitHalf
    );
    var tBotL = intersectRayAABB(
      oCx, oCy, oCz, dCx, dCy, dCz,
      -botHitHalf, 0.0, -botHitHalf,
      botHitHalf, midH, botHitHalf
    );
    var tLocal = (tTopL >= 0 && tBotL >= 0) ? Math.min(tTopL, tBotL) : (tTopL >= 0 ? tTopL : tBotL);
    if (tLocal < 0) return;

    var hlx = oCx + dCx * tLocal;
    var hly = oCy + dCy * tLocal;
    var hlz = oCz + dCz * tLocal;
    var hChX = lm[0] * hlx + lm[4] * hly + lm[8] * hlz + lm[12];
    var hChY = lm[1] * hlx + lm[5] * hly + lm[9] * hlz + lm[13];
    var hChZ = lm[2] * hlx + lm[6] * hly + lm[10] * hlz + lm[14];
    var hWX = chM[0] * hChX + chM[4] * hChY + chM[8] * hChZ + chM[12];
    var hWY = chM[1] * hChX + chM[5] * hChY + chM[9] * hChZ + chM[13];
    var hWZ = chM[2] * hChX + chM[6] * hChY + chM[10] * hChZ + chM[14];
    var dwx = hWX - oxW, dwy = hWY - oyW, dwz = hWZ - ozW;
    var tKey = Math.sqrt(dwx * dwx + dwy * dwy + dwz * dwz);

    if (tKey < bestT) {
      var sl = slots[i];
      var zVal = sl.slotZ !== undefined ? sl.slotZ : sl.z;
      bestT = tKey;
      bestHitKind = 'key';
      bestHitIdx = i;
      bestHit = {
        kind: 'key',
        z: sl.z,
        slotZ: zVal,
        available: isSlotAvailable(zVal) || isSlotAvailable(sl.z),
      };
    }
  }

  /* 1. 主盘整盘外包围盒快速剔除 + 上次命中键优先 + 7行分桶剪枝 + 缓存逆矩阵检测 */
  var mainKeysBroadT = intersectRayAABB(
    rox, roy, roz, rdx, rdy, rdz,
    -CASE_HALF_W, PLATE_Y - 0.15, CASE_Z_MIN,
    CASE_HALF_W, keyZoneTopY, CASE_Z_MAX
  );
  if (mainKeysBroadT >= 0) {
    var skipMainIdx = (lastPickKind === 'key' && lastPickIdx >= 0 && lastPickIdx < slotCount) ? lastPickIdx : -1;
    if (skipMainIdx >= 0) {
      checkMainKeySlotFast(skipMainIdx);
    }
    for (var rbi = 0; rbi < mainRowBuckets.length; rbi++) {
      var rb = mainRowBuckets[rbi];
      var tRow = intersectRayAABB(
        rox, roy, roz, rdx, rdy, rdz,
        rb.minX, PLATE_Y - 0.25, rb.minZ,
        rb.maxX, keyZoneTopY, rb.maxZ
      );
      if (tRow < 0 || tRow > bestT) continue;
      var rInds = rb.indices;
      for (var rii = 0; rii < rInds.length; rii++) {
        var slotIdx = rInds[rii];
        if (slotIdx === skipMainIdx) continue;
        checkMainKeySlotFast(slotIdx);
      }
    }
  }

  /* 1b. 右侧 2×3 副盘矩阵外包围盒快速剔除 + 缓存逆矩阵检测 */
  var hasAuxRay = false;
  var aox = 0, aoy = 0, aoz = 0, adx = 0, ady = 0, adz = 0;
  if (enableAuxPad) {
    var iacm = invAuxChassisMat;
    aox = iacm[0] * oxW + iacm[4] * oyW + iacm[8] * ozW + iacm[12];
    aoy = iacm[1] * oxW + iacm[5] * oyW + iacm[9] * ozW + iacm[13];
    aoz = iacm[2] * oxW + iacm[6] * oyW + iacm[10] * ozW + iacm[14];
    adx = iacm[0] * dxW + iacm[4] * dyW + iacm[8] * dzW;
    ady = iacm[1] * dxW + iacm[5] * dyW + iacm[9] * dzW;
    adz = iacm[2] * dxW + iacm[6] * dyW + iacm[10] * dzW;
    var aLen = Math.sqrt(adx * adx + ady * ady + adz * adz) || 1;
    adx /= aLen; ady /= aLen; adz /= aLen;
    hasAuxRay = true;

    var auxKeysBroadT = intersectRayAABB(
      aox, aoy, aoz, adx, ady, adz,
      AUX_CASE_X_MIN, PLATE_Y - 0.15, AUX_CASE_Z_MIN,
      AUX_CASE_X_MAX, keyZoneTopY, AUX_CASE_Z_MAX
    );
    if (auxKeysBroadT >= 0) {
      var achM = auxChassisMat;
      var skipAuxIdx = (lastPickKind === 'aux-key' && lastPickIdx >= 0 && lastPickIdx < AUX_SLOT_COUNT) ? lastPickIdx : -1;
      for (var akPass = (skipAuxIdx >= 0 ? -1 : 0); akPass < AUX_SLOT_COUNT; akPass++) {
        var ak = akPass < 0 ? skipAuxIdx : akPass;
        if (akPass >= 0 && ak === skipAuxIdx) continue;
        var alm = auxKeyLocalMats[ak];
        var tABroad = intersectRayAABB(
          aox, aoy, aoz, adx, ady, adz,
          alm[12] - 0.85, alm[13] - 0.36, alm[14] - 0.85,
          alm[12] + 0.85, alm[13] + 0.98, alm[14] + 0.85
        );
        if (tABroad < 0 || tABroad > bestT) continue;

        var invAuxCap = auxKeyLocalInvMats[ak];
        if (!auxKeyLocalInvValid[ak]) {
          if (!mat4Invert(invAuxCap, alm)) continue;
          auxKeyLocalInvValid[ak] = 1;
        }

        var oACx = invAuxCap[0] * aox + invAuxCap[4] * aoy + invAuxCap[8] * aoz + invAuxCap[12];
        var oACy = invAuxCap[1] * aox + invAuxCap[5] * aoy + invAuxCap[9] * aoz + invAuxCap[13];
        var oACz = invAuxCap[2] * aox + invAuxCap[6] * aoy + invAuxCap[10] * aoz + invAuxCap[14];
        var dACx = invAuxCap[0] * adx + invAuxCap[4] * ady + invAuxCap[8] * adz;
        var dACy = invAuxCap[1] * adx + invAuxCap[5] * ady + invAuxCap[9] * adz;
        var dACz = invAuxCap[2] * adx + invAuxCap[6] * ady + invAuxCap[10] * adz;
        var dACLen = Math.hypot(dACx, dACy, dACz) || 1;
        dACx /= dACLen; dACy /= dACLen; dACz /= dACLen;

        var tATop = intersectRayAABB(
          oACx, oACy, oACz, dACx, dACy, dACz,
          -topHitHalf, midH, -topHitHalf - 0.025,
          topHitHalf, capMaxY, topHitHalf
        );
        var tABot = intersectRayAABB(
          oACx, oACy, oACz, dACx, dACy, dACz,
          -botHitHalf, 0.0, -botHitHalf,
          botHitHalf, midH, botHitHalf
        );
        var tALocal = (tATop >= 0 && tABot >= 0) ? Math.min(tATop, tABot) : (tATop >= 0 ? tATop : tABot);
        if (tALocal < 0) continue;

        var ahlx = oACx + dACx * tALocal;
        var ahly = oACy + dACy * tALocal;
        var ahlz = oACz + dACz * tALocal;
        var aChX = alm[0] * ahlx + alm[4] * ahly + alm[8] * ahlz + alm[12];
        var aChY = alm[1] * ahlx + alm[5] * ahly + alm[9] * ahlz + alm[13];
        var aChZ = alm[2] * ahlx + alm[6] * ahly + alm[10] * ahlz + alm[14];
        var aWX = achM[0] * aChX + achM[4] * aChY + achM[8] * aChZ + achM[12];
        var aWY = achM[1] * aChX + achM[5] * aChY + achM[9] * aChZ + achM[13];
        var aWZ = achM[2] * aChX + achM[6] * aChY + achM[10] * aChZ + achM[14];
        var tAuxKey = Math.hypot(aWX - oxW, aWY - oyW, aWZ - ozW);

        if (tAuxKey < bestT) {
          var aSlot = state.auxModels[ak] || DEFAULT_AUX_MODELS[ak];
          bestT = tAuxKey;
          bestHitKind = 'aux-key';
          bestHitIdx = ak;
          bestHit = {
            kind: 'aux-key',
            auxIndex: ak,
            id: aSlot.id,
            available: Boolean(aSlot.available),
          };
        }
      }
    }
  }

  /* 2. 精确射线检测第 1 行 4 枚 3D 物理硬件控件（零投影计算！） */
  var ctrlBoxes = computeControlPickBounds();
  for (var ci = 0; ci < ctrlBoxes.length; ci++) {
    var cb = ctrlBoxes[ci];
    var tCtrl = intersectRayAABB(
      rox, roy, roz, rdx, rdy, rdz,
      cb.minX, cb.minY, cb.minZ,
      cb.maxX, cb.maxY, cb.maxZ
    );
    if (tCtrl >= 0) {
      var hxC = rox + rdx * tCtrl;
      var hyC = roy + rdy * tCtrl;
      var hzC = roz + rdz * tCtrl;
      var hitValid = true;
      if (cb.shape === 'disc' && cb.radius > 0) {
        hitValid = Math.hypot(hxC - cb.cx3d, hzC - cb.cz3d) <= cb.radius + 0.025;
      }
      if (hitValid) {
        var cWX = chM[0] * hxC + chM[4] * hyC + chM[8] * hzC + chM[12];
        var cWY = chM[1] * hxC + chM[5] * hyC + chM[9] * hzC + chM[13];
        var cWZ = chM[2] * hxC + chM[6] * hyC + chM[10] * hzC + chM[14];
        var tCtrlW = Math.hypot(cWX - oxW, cWY - oyW, cWZ - ozW);
        if (tCtrlW < bestT) {
          bestT = tCtrlW;
          bestHitKind = 'control';
          bestHitIdx = ci;
          bestHit = { kind: 'control', id: cb.id, action: cb.action };
        }
      }
    }
  }

  /* 3. 检测一体成型屏幕三维平面 y = DECK_GLASS_Y 内的光纤滑轨档位热区 (u, v) */
  if (Math.abs(rdy) > 1e-6) {
    var tOled = (DECK_GLASS_Y - roy) / rdy;
    if (tOled >= 0) {
      var oledHitX = rox + rdx * tOled;
      var oledHitZ = roz + rdz * tOled;
      var oWX = chM[0] * oledHitX + chM[4] * DECK_GLASS_Y + chM[8] * oledHitZ + chM[12];
      var oWY = chM[1] * oledHitX + chM[5] * DECK_GLASS_Y + chM[9] * oledHitZ + chM[13];
      var oWZ = chM[2] * oledHitX + chM[6] * DECK_GLASS_Y + chM[10] * oledHitZ + chM[14];
      var tOledW = Math.hypot(oWX - oxW, oWY - oyW, oWZ - ozW);
      if (tOledW < bestT) {
        var uScreen = (oledHitX - DECK_X_MIN) / (DECK_X_MAX - DECK_X_MIN);
        var vScreen = (oledHitZ - DECK_Z_MIN) / (DECK_Z_MAX - DECK_Z_MIN);
        if (uScreen >= 0 && uScreen <= 1 && vScreen >= 0 && vScreen <= 1) {
          var effortCaps = computeEffortButtonLayouts();
          for (var ei = 0; ei < effortCaps.length; ei++) {
            var ef = effortCaps[ei];
            if (uScreen >= ef.u0 && uScreen <= ef.u1 && vScreen >= ef.v0 && vScreen <= ef.v1) {
              bestT = tOledW;
              bestHitKind = 'effort';
              bestHitIdx = ei;
              bestHit = { kind: 'effort', effort: ef.effort };
              break;
            }
          }
        }
      }
    }
  }

  if (bestHit) {
    lastPickKind = bestHitKind;
    lastPickIdx = bestHitIdx;
    return bestHit;
  }
  lastPickKind = null;
  lastPickIdx = -1;

  /* 4. 检测主盘与副盘 Step-Bezel CNC 立体铝壳（含大角度旋转后的侧面与二段式底壳） */
  var tChassis = intersectRayAABB(
    rox, roy, roz, rdx, rdy, rdz,
    -CASE_HALF_W, CASE_Y_BOT - 0.04, CASE_Z_MIN,
    CASE_HALF_W, CASE_Y_TOP + 0.05, CASE_Z_MAX
  );
  if (tChassis >= 0) {
    var chHitX = rox + rdx * tChassis;
    var chHitZ = roz + rdz * tChassis - (CASE_Z_MIN + CASE_Z_MAX) * 0.5;
    var halfD = (CASE_Z_MAX - CASE_Z_MIN) * 0.5;
    if (sdRoundedBox2D(chHitX, chHitZ, CASE_HALF_W, halfD, CASE_CORNER_R) <= 0.10) {
      return { kind: 'chassis' };
    }
  }

  if (enableAuxPad && hasAuxRay) {
    var tAuxChassis = intersectRayAABB(
      aox, aoy, aoz, adx, ady, adz,
      AUX_CASE_X_MIN, CASE_Y_BOT - 0.04, AUX_CASE_Z_MIN,
      AUX_CASE_X_MAX, CASE_Y_TOP + 0.05, AUX_CASE_Z_MAX
    );
    if (tAuxChassis >= 0) {
      var aChHitX = aox + adx * tAuxChassis - AUX_CENTER_X;
      var aChHitZ = aoz + adz * tAuxChassis - AUX_CENTER_Z;
      var aHalfW = (AUX_CASE_X_MAX - AUX_CASE_X_MIN) * 0.5;
      var aHalfD = (AUX_CASE_Z_MAX - AUX_CASE_Z_MIN) * 0.5;
      if (sdRoundedBox2D(aChHitX, aChHitZ, aHalfW, aHalfD, AUX_CASE_CORNER_R) <= 0.10) {
        return { kind: 'chassis' };
      }
    }
  }

  return null;
}

function projectBoxToCssRect(minX, minY, minZ, maxX, maxY, maxZ, localMat) {
  var left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (var ix = 0; ix < 2; ix++) {
    var bx = ix === 0 ? minX : maxX;
    for (var iy = 0; iy < 2; iy++) {
      var by = iy === 0 ? minY : maxY;
      for (var iz = 0; iz < 2; iz++) {
        var cx = bx, cy = by, cz = iz === 0 ? minZ : maxZ;
        if (localMat) {
          var lp = transformPoint4(localMat, cx, cy, cz, 1.0, _tmpVec4C);
          cx = lp[0]; cy = lp[1]; cz = lp[2];
        }
        var pt = projectChassisPointToPx(cx, cy, cz, 1.0);
        if (pt) {
          if (pt[0] < left) left = pt[0];
          if (pt[0] > right) right = pt[0];
          if (pt[1] < top) top = pt[1];
          if (pt[1] > bottom) bottom = pt[1];
        }
      }
    }
  }
  if (!Number.isFinite(left)) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  return {
    left: Math.round(left * 100) / 100,
    top: Math.round(top * 100) / 100,
    width: Math.max(1, Math.round((right - left) * 100) / 100),
    height: Math.max(1, Math.round((bottom - top) * 100) / 100),
  };
}

function projectAuxBoxToCssRect(minX, minY, minZ, maxX, maxY, maxZ, localMat) {
  var left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (var ix = 0; ix < 2; ix++) {
    var bx = ix === 0 ? minX : maxX;
    for (var iy = 0; iy < 2; iy++) {
      var by = iy === 0 ? minY : maxY;
      for (var iz = 0; iz < 2; iz++) {
        var cx = bx, cy = by, cz = iz === 0 ? minZ : maxZ;
        if (localMat) {
          var lp = transformPoint4(localMat, cx, cy, cz, 1.0, _tmpVec4C);
          cx = lp[0]; cy = lp[1]; cz = lp[2];
        }
        var pt = projectAuxChassisPointToPx(cx, cy, cz, 1.0);
        if (pt) {
          if (pt[0] < left) left = pt[0];
          if (pt[0] > right) right = pt[0];
          if (pt[1] < top) top = pt[1];
          if (pt[1] > bottom) bottom = pt[1];
        }
      }
    }
  }
  if (!Number.isFinite(left)) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  return {
    left: Math.round(left * 100) / 100,
    top: Math.round(top * 100) / 100,
    width: Math.max(1, Math.round((right - left) * 100) / 100),
    height: Math.max(1, Math.round((bottom - top) * 100) / 100),
  };
}

function projectPlanarQuadToCssRect(x0, z0, x1, z1, yPlane) {
  var corners = [
    projectChassisPointToPx(x0, yPlane, z0, 1.0),
    projectChassisPointToPx(x1, yPlane, z0, 1.0),
    projectChassisPointToPx(x1, yPlane, z1, 1.0),
    projectChassisPointToPx(x0, yPlane, z1, 1.0),
  ];
  var left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (var i = 0; i < 4; i++) {
    var pt = corners[i];
    if (pt) {
      if (pt[0] < left) left = pt[0];
      if (pt[0] > right) right = pt[0];
      if (pt[1] < top) top = pt[1];
      if (pt[1] > bottom) bottom = pt[1];
    }
  }
  if (!Number.isFinite(left)) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  return {
    left: Math.round(left * 100) / 100,
    top: Math.round(top * 100) / 100,
    width: Math.max(1, Math.round((right - left) * 100) / 100),
    height: Math.max(1, Math.round((bottom - top) * 100) / 100),
  };
}

function getInteractiveProjectedRects(rectOpts) {
  var includeKeys = !(rectOpts && rectOpts.includeKeys === false);
  var curRect = readCanvasCssRect(false);
  if (
    curRect &&
    curRect.width > 80 &&
    curRect.height > 60 &&
    (Math.abs(curRect.width - cssWidth) > 0.01 || Math.abs(curRect.height - cssHeight) > 0.01)
  ) {
    cssWidth = curRect.width;
    cssHeight = curRect.height;
    updateTransforms();
  }
  var mainChassisRect = projectBoxToCssRect(-CASE_HALF_W, CASE_Y_BOT, CASE_Z_MIN, CASE_HALF_W, CASE_Y_TOP, CASE_Z_MAX, null);
  var auxChassisRect = enableAuxPad
    ? projectAuxBoxToCssRect(AUX_CASE_X_MIN, CASE_Y_BOT, AUX_CASE_Z_MIN, AUX_CASE_X_MAX, CASE_Y_TOP, AUX_CASE_Z_MAX, null)
    : null;
  var chassisRect = mainChassisRect;
  if (auxChassisRect && auxChassisRect.width > 1 && mainChassisRect.width > 1) {
    var uLeft = Math.min(mainChassisRect.left, auxChassisRect.left);
    var uTop = Math.min(mainChassisRect.top, auxChassisRect.top);
    var uRight = Math.max(mainChassisRect.left + mainChassisRect.width, auxChassisRect.left + auxChassisRect.width);
    var uBottom = Math.max(mainChassisRect.top + mainChassisRect.height, auxChassisRect.top + auxChassisRect.height);
    chassisRect = {
      left: Math.round(uLeft * 100) / 100,
      top: Math.round(uTop * 100) / 100,
      width: Math.max(1, Math.round((uRight - uLeft) * 100) / 100),
      height: Math.max(1, Math.round((uBottom - uTop) * 100) / 100),
    };
  }
  var deckRect = projectPlanarQuadToCssRect(DECK_X_MIN, DECK_Z_MIN, DECK_X_MAX, DECK_Z_MAX, DECK_GLASS_Y);

  var keys = [];
  var availableKeys = [];
  if (includeKeys) for (var i = 0; i < slotCount; i++) {
    var sl = slots[i];
    var zVal = sl.slotZ !== undefined ? sl.slotZ : sl.z;
    var isAvail = isSlotAvailable(zVal) || isSlotAvailable(sl.z);
    var isLifted = keyLiftCur[i] > 0.05;
    var r = projectBoxToCssRect(
      isLifted ? -0.41 : -CAP_TOP_HALF,
      isLifted ? 0.06 : CAP_HEIGHT * 0.55,
      isLifted ? -0.41 : -CAP_TOP_HALF,
      isLifted ? 0.41 : CAP_TOP_HALF,
      CAP_HEIGHT,
      isLifted ? 0.41 : CAP_TOP_HALF,
      keyLocalMats[i]
    );
    var restBaseY = CAP_Y_BASE + slotCoords[i].rowYBias;
    var curOriginY = keyLocalMats[i][13];
    var entry = {
      z: sl.z,
      slotZ: zVal,
      symbol: sl.symbol,
      name: sl.name,
      zh: sl.zh,
      numLabel: sl.numLabel,
      available: isAvail,
      selected: state.selectedZ === zVal || state.selectedZ === sl.z,
      liftY: (Math.round((curOriginY - restBaseY) * 10000) / 10000) + 0,
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      cx: Math.round((r.left + r.width * 0.5) * 100) / 100,
      cy: Math.round((r.top + r.height * 0.5) * 100) / 100,
    };
    keys.push(entry);
    if (isAvail) availableKeys.push(entry);
  }

  var auxKeys = [];
  if (includeKeys && enableAuxPad) {
    for (var ak = 0; ak < AUX_SLOT_COUNT; ak++) {
      var aSlot = state.auxModels[ak] || DEFAULT_AUX_MODELS[ak];
      var aAvail = Boolean(aSlot && aSlot.available);
      var aLifted = auxKeyLiftCur[ak] > 0.05;
      var ar = projectAuxBoxToCssRect(
        aLifted ? -0.41 : -CAP_TOP_HALF,
        aLifted ? 0.06 : CAP_HEIGHT * 0.55,
        aLifted ? -0.41 : -CAP_TOP_HALF,
        aLifted ? 0.41 : CAP_TOP_HALF,
        CAP_HEIGHT,
        aLifted ? 0.41 : CAP_TOP_HALF,
        auxKeyLocalMats[ak]
      );
      var aRestBaseY = CAP_Y_BASE + auxSlotCoords[ak].rowYBias;
      var aCurOriginY = auxKeyLocalMats[ak][13];
      auxKeys.push({
        auxIndex: ak,
        id: aSlot.id,
        shortLabel: aSlot.shortLabel,
        available: aAvail,
        selected: state.selectedAuxIndex === ak && !(ak === 0 && state.orchLatched),
        latched: ak === 0 ? Boolean(state.orchLatched) : false,
        liftY: (Math.round((aCurOriginY - aRestBaseY) * 10000) / 10000) + 0,
        left: ar.left,
        top: ar.top,
        width: ar.width,
        height: ar.height,
        cx: Math.round((ar.left + ar.width * 0.5) * 100) / 100,
        cy: Math.round((ar.top + ar.height * 0.5) * 100) / 100,
      });
    }
  }

  var effortLayouts = computeEffortButtonLayouts();
  var efforts = effortLayouts.map(function (ef) {
    var er = projectPlanarQuadToCssRect(ef.x0, ef.z0, ef.x1, ef.z1, DECK_GLASS_Y);
    return {
      effort: ef.effort,
      label: ef.label,
      active: ef.active,
      left: er.left,
      top: er.top,
      width: er.width,
      height: er.height,
      cx: Math.round((er.left + er.width * 0.5) * 100) / 100,
      cy: Math.round((er.top + er.height * 0.5) * 100) / 100,
    };
  });

  var rawControls = computeControlLayouts();
  var controlsMap = {};
  var controlList = [];
  for (var cli = 0; cli < rawControls.length; cli++) {
    var rc = rawControls[cli];
    var pubCtrl = {
      id: rc.id,
      action: rc.action,
      left: rc.left,
      top: rc.top,
      width: rc.width,
      height: rc.height,
      cx: rc.cx,
      cy: rc.cy,
      muted: rc.muted,
      isRotated: rc.isRotated,
    };
    controlsMap[rc.id] = pubCtrl;
    controlList.push(pubCtrl);
  }

  return {
    chassis: chassisRect,
    mainChassis: mainChassisRect,
    auxChassis: auxChassisRect,
    deck: deckRect,
    keys: keys,
    availableKeys: availableKeys,
    auxKeys: auxKeys,
    efforts: efforts,
    controls: controlsMap,
    controlList: controlList,
  };
}
