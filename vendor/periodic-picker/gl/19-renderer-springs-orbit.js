function stepExactSecondOrderSpring(cur, vel, target, wn, zeta, dt) {
  var e0 = cur - target;
  var alpha = zeta * wn;
  var wd = wn * Math.sqrt(Math.max(1e-6, 1.0 - zeta * zeta));
  var expTerm = Math.exp(-alpha * dt);
  var wdDt = wd * dt;
  var cosTerm = Math.cos(wdDt);
  var sinTerm = Math.sin(wdDt);
  var c2 = (vel + alpha * e0) / wd;

  var nextErr = expTerm * (e0 * cosTerm + c2 * sinTerm);
  var nextVel = expTerm * (vel * cosTerm - ((alpha * vel + wn * wn * e0) / wd) * sinTerm);
  _spOut[0] = target + nextErr;
  _spOut[1] = nextVel;
  _spOut[2] = Math.abs(nextErr) + Math.abs(nextVel) * 0.085;
  return _spOut;
}

function stepDampedSpring(cur, vel, target, stiffness, damping, dt) {
  var force = (target - cur) * stiffness;
  var nextVel = (vel + force * dt) * Math.exp(-damping * dt);
  var nextCur = cur + nextVel * dt;
  _spOut[0] = nextCur;
  _spOut[1] = nextVel;
  _spOut[2] = Math.abs(target - nextCur) + Math.abs(nextVel) * 0.08;
  return _spOut;
}

function isMagneticSpringAtRest() {
  return (
    Math.abs(liftPitchCur - tgtLiftPitch) < IDLE_EPS &&
    Math.abs(liftRollCur - tgtLiftRoll) < IDLE_EPS &&
    Math.abs(liftYawCur - tgtLiftYaw) < IDLE_EPS &&
    Math.abs(liftMagXCur - tgtLiftMagX) < IDLE_EPS &&
    Math.abs(liftMagZCur - tgtLiftMagZ) < IDLE_EPS &&
    Math.abs(fltLiftPitch - tgtLiftPitch) < IDLE_EPS &&
    Math.abs(fltLiftRoll - tgtLiftRoll) < IDLE_EPS &&
    Math.abs(liftPitchVel) < IDLE_EPS * 8.0 &&
    Math.abs(liftRollVel) < IDLE_EPS * 8.0 &&
    Math.abs(liftYawVel) < IDLE_EPS * 8.0 &&
    Math.abs(liftMagXVel) < IDLE_EPS * 8.0 &&
    Math.abs(liftMagZVel) < IDLE_EPS * 8.0
  );
}

var _springStep = {
  maxErr: 0, zeroGKeepAlive: false, effortLiftTarget: 0, symTarget: 0,
  wantOrchLatch: 0, tgtGyroPitch: 0, tgtGyroRoll: 0, tgtGyroYaw: 0,
};
function advanceOrbitAndMagneticSprings(dt, reduced, slamGlobal, outStep) {

  var prevOrbPitch = orbitPitchCur;
  var prevOrbYaw = orbitYawCur;
  var maxErr = 0;
  var zeroGKeepAlive = false;

  /* 1. 推进 Apple 官网级 1:1 紧耦合旋转伺服 (wn=38.0, zeta=0.96)、动量惯性滑停 (damping=6.0) 与双盘磁吸共轨 */
  if (reduced) {
    if (orbitMode === 'reset') {
      orbitPitchCur = 0;
      orbitYawCur = 0;
      orbitTargetPitch = 0;
      orbitTargetYaw = 0;
    } else if (orbitServoActive || orbitMode === 'servo') {
      orbitPitchCur = orbitTargetPitch;
      orbitYawCur = orbitTargetYaw;
    }
    orbitServoActive = false;
    orbitPitchVel = 0;
    orbitYawVel = 0;
    orbitMode = 'idle';
    chassisInstVelPitch = 0;
    chassisInstVelYaw = 0;
    auxOrbitPitchCur = orbitPitchCur;
    auxOrbitYawCur = orbitYawCur;
    auxOrbitPitchVel = 0;
    auxOrbitYawVel = 0;
    auxPhaseLiftY = 0;
  } else if (orbitServoActive || orbitMode === 'servo') {
    var sv = stepExactSecondOrderSpring(orbitPitchCur, orbitPitchVel, orbitTargetPitch, ORBIT_SERVO_WN, ORBIT_SERVO_ZETA, dt);
    orbitPitchCur = clamp(sv[0], ORBIT_PITCH_MIN, ORBIT_PITCH_MAX); orbitPitchVel = sv[1]; var svPE = sv[2];
    sv = stepExactSecondOrderSpring(orbitYawCur, orbitYawVel, orbitTargetYaw, ORBIT_SERVO_WN, ORBIT_SERVO_ZETA, dt);
    orbitYawCur = clamp(sv[0], -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT); orbitYawVel = sv[1]; var svYE = sv[2];
    if (svPE < IDLE_EPS && svYE < IDLE_EPS) { orbitPitchCur = orbitTargetPitch; orbitYawCur = orbitTargetYaw; orbitPitchVel = 0; orbitYawVel = 0; }
    else maxErr = Math.max(maxErr, svPE, svYE);
  } else if (orbitMode === 'fling') {
    var dampF = Math.exp(-ORBIT_FLING_DAMP * dt);
    orbitPitchCur = clamp(orbitPitchCur + orbitPitchVel * dt, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
    orbitYawCur = clamp(orbitYawCur + orbitYawVel * dt, -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT);
    if (orbitPitchCur <= ORBIT_PITCH_MIN + 1e-5 || orbitPitchCur >= ORBIT_PITCH_MAX - 1e-5) {
      orbitPitchVel *= 0.22;
    }
    if (Math.abs(orbitYawCur) >= ORBIT_YAW_LIMIT - 1e-5) {
      orbitYawVel *= 0.22;
    }
    orbitPitchVel *= dampF;
    orbitYawVel *= dampF;
    orbitTargetPitch = orbitPitchCur;
    orbitTargetYaw = orbitYawCur;
    var flingSpeed = Math.hypot(orbitPitchVel, orbitYawVel);
    if (flingSpeed < 0.0055) {
      orbitPitchVel = 0;
      orbitYawVel = 0;
      orbitMode = 'idle';
    } else {
      maxErr = Math.max(maxErr, flingSpeed * 0.14);
    }
  } else if (orbitMode === 'reset') {
    var rv = stepExactSecondOrderSpring(orbitPitchCur, orbitPitchVel, 0.0, ORBIT_RESET_WN, ORBIT_RESET_ZETA, dt);
    orbitPitchCur = rv[0]; orbitPitchVel = rv[1]; var rPE = rv[2];
    rv = stepExactSecondOrderSpring(orbitYawCur, orbitYawVel, 0.0, ORBIT_RESET_WN, ORBIT_RESET_ZETA, dt);
    orbitYawCur = rv[0]; orbitYawVel = rv[1]; var rYE = rv[2];
    orbitTargetPitch = orbitPitchCur; orbitTargetYaw = orbitYawCur;
    if (rPE < IDLE_EPS && rYE < IDLE_EPS) { orbitPitchCur = orbitYawCur = orbitTargetPitch = orbitTargetYaw = orbitPitchVel = orbitYawVel = 0; orbitMode = 'idle'; }
    else maxErr = Math.max(maxErr, rPE, rYE);
  }

  if (!reduced) {
    chassisInstVelPitch += ((orbitPitchCur - prevOrbPitch) / dt - chassisInstVelPitch) * (1.0 - Math.exp(-24.0 * dt));
    chassisInstVelYaw += ((orbitYawCur - prevOrbYaw) / dt - chassisInstVelYaw) * (1.0 - Math.exp(-24.0 * dt));
    if (Math.abs(chassisInstVelPitch) < 0.002) chassisInstVelPitch = 0;
    if (Math.abs(chassisInstVelYaw) < 0.002) chassisInstVelYaw = 0;

    /* 右侧 2×3 副盘围绕同一舞台原点磁吸共轨旋转（叠加 ~3.2% 优雅失重惯性相位差，停稳后 100% 归零对齐） */
    var tgtAuxPitch = clamp(
      orbitPitchCur - chassisInstVelPitch * AUX_COORBIT_LAG_RATIO,
      ORBIT_PITCH_MIN,
      ORBIT_PITCH_MAX
    );
    var tgtAuxYaw = clamp(
      orbitYawCur - chassisInstVelYaw * AUX_COORBIT_LAG_RATIO,
      -ORBIT_YAW_LIMIT,
      ORBIT_YAW_LIMIT
    );
    var sa = stepExactSecondOrderSpring(auxOrbitPitchCur, auxOrbitPitchVel, tgtAuxPitch, 28.0, 0.92, dt);
    auxOrbitPitchCur = sa[0]; auxOrbitPitchVel = sa[1]; var aPE = sa[2];
    sa = stepExactSecondOrderSpring(auxOrbitYawCur, auxOrbitYawVel, tgtAuxYaw, 28.0, 0.92, dt);
    auxOrbitYawCur = sa[0]; auxOrbitYawVel = sa[1]; var aYE = sa[2];
    auxPhaseLiftY = clamp(-chassisInstVelYaw * 0.015, -0.038, 0.038);
    if (aPE < IDLE_EPS && aYE < IDLE_EPS && Math.abs(chassisInstVelPitch) < 0.002 && Math.abs(chassisInstVelYaw) < 0.002) {
      auxOrbitPitchCur = orbitPitchCur; auxOrbitYawCur = orbitYawCur; auxOrbitPitchVel = auxOrbitYawVel = auxPhaseLiftY = 0;
    } else maxErr = Math.max(maxErr, aPE, aYE);
  }

  /* 1b. 推进思考档位阶梯悬浮高度（0.40U..1.06U）与 High/Extra 邻键失重共鸣（<= 1.65U） */
  effortTierCur = resolveEffortTier(state.deckInfo);
  var effortLiftTarget = EFFORT_TIER_LIFTS[effortTierCur];
  var hasAnyFloating = !slamGlobal && (
    (state.selectedZ !== null && state.selectedZ !== undefined) ||
    (enableAuxPad && state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined)
  );
  var symTarget = hasAnyFloating ? NEIGHBOR_SYMPATHY_LIFTS[effortTierCur] : 0.0;
  if (reduced) {
    effortLiftHeightCur = effortLiftTarget;
    effortLiftHeightVel = 0;
    neighborSympathyCur = symTarget;
    neighborSympathyVel = 0;
  } else if (slamGlobal) {
    var slamSymAlign = 1.0 - Math.exp(-52.0 * dt);
    effortLiftHeightCur = effortLiftTarget;
    effortLiftHeightVel = 0;
    neighborSympathyCur += (0.0 - neighborSympathyCur) * slamSymAlign;
    neighborSympathyVel = 0;
    if (neighborSympathyCur < IDLE_EPS) neighborSympathyCur = 0.0;
    else maxErr = Math.max(maxErr, neighborSympathyCur);
  } else {
    var sEffH = stepExactSecondOrderSpring(effortLiftHeightCur, effortLiftHeightVel, effortLiftTarget, 20.0, 0.88, dt);
    effortLiftHeightCur = clamp(sEffH[0], 0.24, 1.25);
    effortLiftHeightVel = sEffH[1];
    var effHErr = sEffH[2];

    var sSym = stepExactSecondOrderSpring(neighborSympathyCur, neighborSympathyVel, symTarget, 18.0, 0.88, dt);
    neighborSympathyCur = clamp(sSym[0], 0.0, 0.12);
    neighborSympathyVel = sSym[1];

    maxErr = Math.max(maxErr, effHErr, sSym[2]);
  }

  /* 2. 推进全局动效三件套（Intro Wake / 90+6 Key Wave Ripple / Energy Pulse） */
  if (introActive) {
    if (reduced) {
      introActive = false;
      introElapsed = INTRO_WAKE_DURATION;
      sweepWaveWeight = 0.0;
    } else {
      introElapsed += dt;
      if (introElapsed >= INTRO_WAKE_DURATION) {
        introActive = false;
        introElapsed = INTRO_WAKE_DURATION;
        sweepWaveWeight = 0.0;
      } else {
        var wp = clamp(introElapsed / INTRO_WAKE_DURATION, 0, 1);
        sweepWaveX = -12.4 + wp * 27.6;
        sweepWaveWeight = Math.sin(wp * Math.PI);
        maxErr = Math.max(maxErr, 0.05);
      }
    }
  } else {
    sweepWaveWeight = 0.0;
  }

  if (waveRipples.length > 0) {
    if (reduced) {
      waveRipples.length = 0;
    } else {
      for (var rIdx = waveRipples.length - 1; rIdx >= 0; rIdx--) {
        waveRipples[rIdx].elapsed += dt;
        if (waveRipples[rIdx].elapsed >= WAVE_RIPPLE_DURATION) {
          waveRipples.splice(rIdx, 1);
        } else {
          maxErr = Math.max(maxErr, 0.04);
        }
      }
    }
  }

  if (auxPageWaveActive) {
    if (reduced) {
      auxPageWaveActive = false;
      auxPageWaveElapsed = 0;
    } else {
      auxPageWaveElapsed += dt;
      if (auxPageWaveElapsed >= AUX_PAGE_WAVE_DURATION) {
        auxPageWaveActive = false;
        auxPageWaveElapsed = 0;
        shadowDirty = true;
      } else {
        maxErr = Math.max(maxErr, 0.04);
      }
    }
  }

  if (energyPulseActive) {
    if (reduced) {
      energyPulseActive = false;
      energyPulseVal = 0.0;
    } else {
      energyPulseElapsed += dt;
      if (energyPulseElapsed >= ENERGY_PULSE_DURATION) {
        energyPulseActive = false;
        energyPulseElapsed = 0;
        energyPulseVal = 0.0;
      } else {
        var ep = clamp(energyPulseElapsed / ENERGY_PULSE_DURATION, 0, 1);
        energyPulseVal = Math.sin(Math.PI * Math.pow(ep, 0.62)) * (1.0 - ep * 0.24) * energyPulseAmp;
        maxErr = Math.max(maxErr, 0.03);
      }
    }
  } else {
    energyPulseVal = 0.0;
  }

  /* 3. 推进浮空键帽「反重力陀螺仪抗倾解耦 (~40% World-Up Counter-Balance)」与「太空微失重慢漂浮 (~2.46s -> 0fps)」 */
  var tgtGyroPitch = 0;
  var tgtGyroRoll = 0;
  var tgtGyroYaw = 0;
  var refOrbPitch = (enableAuxPad && state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined)
    ? auxOrbitPitchCur
    : orbitPitchCur;
  var refOrbYaw = (enableAuxPad && state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined)
    ? auxOrbitYawCur
    : orbitYawCur;
  if (!slamGlobal && Math.hypot(refOrbPitch, refOrbYaw) > 1e-4) {
    var cyO = Math.cos(refOrbYaw), syO = Math.sin(refOrbYaw);
    var cxO = Math.cos(refOrbPitch), sxO = Math.sin(refOrbPitch);
    var upLx = syO * sxO;
    var upLy = cxO;
    var upLz = -cyO * sxO;
    tgtGyroPitch = clamp(
      Math.atan2(upLz, Math.max(0.25, upLy)) * GYRO_COUNTER_RATIO - chassisInstVelPitch * 0.048,
      -GYRO_COUNTER_MAX_RAD,
      GYRO_COUNTER_MAX_RAD
    );
    tgtGyroRoll = clamp(
      -Math.atan2(upLx, Math.max(0.25, upLy)) * GYRO_COUNTER_RATIO + chassisInstVelYaw * 0.044,
      -GYRO_COUNTER_MAX_RAD,
      GYRO_COUNTER_MAX_RAD
    );
    tgtGyroYaw = clamp(-refOrbYaw * 0.16 - chassisInstVelYaw * 0.030, -0.24, 0.24);
  }

  if (reduced || slamGlobal) {
    var gAlign = reduced ? 1.0 : 1.0 - Math.exp(-45.0 * dt);
    gyroPitchCur += (0 - gyroPitchCur) * gAlign;
    gyroRollCur += (0 - gyroRollCur) * gAlign;
    gyroYawCur += (0 - gyroYawCur) * gAlign;
    gyroPitchVel = 0; gyroRollVel = 0; gyroYawVel = 0;
    zeroGRemainSec = 0;
    zeroGEnvCur = 0;
  } else {
    var gP = stepExactSecondOrderSpring(gyroPitchCur, gyroPitchVel, tgtGyroPitch, 16.0, 0.82, dt);
    gyroPitchCur = gP[0]; gyroPitchVel = gP[1]; maxErr = Math.max(maxErr, gP[2]);
    var gR = stepExactSecondOrderSpring(gyroRollCur, gyroRollVel, tgtGyroRoll, 16.0, 0.82, dt);
    gyroRollCur = gR[0]; gyroRollVel = gR[1]; maxErr = Math.max(maxErr, gR[2]);
    var gY = stepExactSecondOrderSpring(gyroYawCur, gyroYawVel, tgtGyroYaw, 16.0, 0.82, dt);
    gyroYawCur = gY[0]; gyroYawVel = gY[1]; maxErr = Math.max(maxErr, gY[2]);

    if (zeroGRemainSec > 0) {
      zeroGRemainSec = Math.max(0, zeroGRemainSec - dt);
      zeroGEnvCur = smootherstepScalar(0.0, 0.68, zeroGRemainSec);
      zeroGPhase += dt * (0.45 + 0.55 * zeroGEnvCur);
      fluxPhase += dt * (0.85 + effortTierCur * 0.16 + energyPulseVal * 1.6);
      if (zeroGRemainSec > 0) {
        zeroGKeepAlive = true;
      }
    } else {
      zeroGEnvCur = 0;
      if (energyPulseActive || introActive || orbitMode !== 'idle') {
        fluxPhase += dt * (0.95 + effortTierCur * 0.16 + energyPulseVal * 1.6);
      }
    }
  }

  /* 4. 推进近场玉石重镇纸二阶浓稠磁流体弹簧（主盘与副盘浮空键共享） */
  recomputePointerTargets();

  if (reduced) {
    fltLiftYaw = tgtLiftYaw;
    fltLiftPitch = tgtLiftPitch;
    fltLiftRoll = tgtLiftRoll;
    fltLiftMagX = tgtLiftMagX;
    fltLiftMagZ = tgtLiftMagZ;
    liftYawCur = tgtLiftYaw;
    liftPitchCur = tgtLiftPitch;
    liftRollCur = tgtLiftRoll;
    liftMagXCur = tgtLiftMagX;
    liftMagZCur = tgtLiftMagZ;
    liftYawVel = 0;
    liftPitchVel = 0;
    liftRollVel = 0;
    liftMagXVel = 0;
    liftMagZVel = 0;
  } else if (slamGlobal) {
    var slamAlign = 1.0 - Math.exp(-48.0 * dt);
    fltLiftYaw = 0; fltLiftPitch = 0; fltLiftRoll = 0; fltLiftMagX = 0; fltLiftMagZ = 0;
    liftYawCur += (0 - liftYawCur) * slamAlign;
    liftPitchCur += (0 - liftPitchCur) * slamAlign;
    liftRollCur += (0 - liftRollCur) * slamAlign;
    liftMagXCur += (0 - liftMagXCur) * slamAlign;
    liftMagZCur += (0 - liftMagZCur) * slamAlign;
    liftYawVel = 0; liftPitchVel = 0; liftRollVel = 0; liftMagXVel = 0; liftMagZVel = 0;
    maxErr = Math.max(
      maxErr,
      Math.abs(liftPitchCur),
      Math.abs(liftRollCur),
      Math.abs(liftMagXCur),
      Math.abs(liftMagZCur)
    );
  } else {
    if (nearTrackingActive && pointerMode === 'client') {
      var alphaIn = 1.0 - Math.exp(-dt / INPUT_SMOOTH_TAU);
      fltLiftPitch += (tgtLiftPitch - fltLiftPitch) * alphaIn;
      fltLiftRoll += (tgtLiftRoll - fltLiftRoll) * alphaIn;
      fltLiftYaw += (tgtLiftYaw - fltLiftYaw) * alphaIn;
      fltLiftMagX += (tgtLiftMagX - fltLiftMagX) * alphaIn;
      fltLiftMagZ += (tgtLiftMagZ - fltLiftMagZ) * alphaIn;
    } else {
      fltLiftPitch = tgtLiftPitch;
      fltLiftRoll = tgtLiftRoll;
      fltLiftYaw = tgtLiftYaw;
      fltLiftMagX = tgtLiftMagX;
      fltLiftMagZ = tgtLiftMagZ;
    }

    var tLim = CAP_TILT_MAX_RAD * 1.15, yLim = CAP_YAW_MAX_RAD * 1.15, sp;
    sp = stepExactSecondOrderSpring(liftPitchCur, liftPitchVel, fltLiftPitch, TILT_SPRING_WN, TILT_SPRING_ZETA, dt);
    liftPitchCur = clamp(sp[0], -tLim, tLim); liftPitchVel = sp[1]; maxErr = Math.max(maxErr, sp[2]);
    sp = stepExactSecondOrderSpring(liftRollCur, liftRollVel, fltLiftRoll, TILT_SPRING_WN, TILT_SPRING_ZETA, dt);
    liftRollCur = clamp(sp[0], -tLim, tLim); liftRollVel = sp[1]; maxErr = Math.max(maxErr, sp[2]);
    sp = stepExactSecondOrderSpring(liftYawCur, liftYawVel, fltLiftYaw, TILT_SPRING_WN, TILT_SPRING_ZETA, dt);
    liftYawCur = clamp(sp[0], -yLim, yLim); liftYawVel = sp[1]; maxErr = Math.max(maxErr, sp[2]);
    var dLim = (pointerMode === 'norm' ? CAP_NORM_DRIFT_COMPAT : CAP_MAGNETIC_DRIFT) * 1.15;
    sp = stepExactSecondOrderSpring(liftMagXCur, liftMagXVel, fltLiftMagX, DRIFT_SPRING_WN, DRIFT_SPRING_ZETA, dt);
    liftMagXCur = clamp(sp[0], -dLim, dLim); liftMagXVel = sp[1]; maxErr = Math.max(maxErr, sp[2]);
    sp = stepExactSecondOrderSpring(liftMagZCur, liftMagZVel, fltLiftMagZ, DRIFT_SPRING_WN, DRIFT_SPRING_ZETA, dt);
    liftMagZCur = clamp(sp[0], -dLim, dLim); liftMagZVel = sp[1]; maxErr = Math.max(maxErr, sp[2]);

    var fltResidual = Math.max(
      Math.abs(tgtLiftPitch - fltLiftPitch),
      Math.abs(tgtLiftRoll - fltLiftRoll),
      Math.abs(tgtLiftMagX - fltLiftMagX),
      Math.abs(tgtLiftMagZ - fltLiftMagZ)
    );
    maxErr = Math.max(maxErr, fltResidual);
  }

  outStep.maxErr = maxErr;
  outStep.zeroGKeepAlive = zeroGKeepAlive;
  outStep.effortLiftTarget = effortLiftTarget;
  outStep.symTarget = symTarget;
  outStep.tgtGyroPitch = tgtGyroPitch;
  outStep.tgtGyroRoll = tgtGyroRoll;
  outStep.tgtGyroYaw = tgtGyroYaw;
}
