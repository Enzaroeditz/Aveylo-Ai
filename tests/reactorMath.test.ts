import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { applyDragDeltaQuaternion } from '../src/components/MoshiOrbCore.tsx';

test('applyDragDeltaQuaternion preserves unit length and avoids NaN', () => {
  const q = new THREE.Quaternion();
  for (let i = 0; i < 200; i++) {
    applyDragDeltaQuaternion(q, 18 * Math.sin(i), 24 * Math.cos(i * 0.7));
    assert.ok(Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w));
    assert.ok(Math.abs(q.length() - 1) < 1e-6);
  }
});

test('applyDragDeltaQuaternion rotates past +/-90 deg pitch without gimbal lock', () => {
  const q = new THREE.Quaternion();
  const forward = new THREE.Vector3(0, 0, 1);

  // Rotate vertically well past 90 degrees (pi rad -> ~370 px at default sensitivity 0.0085)
  applyDragDeltaQuaternion(q, 0, 380);
  const rotatedPitch = forward.clone().applyQuaternion(q);
  assert.ok(rotatedPitch.z < -0.9, `expected flipped Z after >180deg pitch, got ${rotatedPitch.z}`);

  // Subsequent horizontal drag still produces smooth camera-space yaw
  const beforeYaw = rotatedPitch.clone();
  applyDragDeltaQuaternion(q, 185, 0);
  const afterYaw = forward.clone().applyQuaternion(q);
  assert.ok(Math.abs(afterYaw.x - beforeYaw.x) > 0.5, 'expected significant horizontal yaw response');
});

test('applyDragDeltaQuaternion maps positive dx to positive Y-axis turn', () => {
  const q = new THREE.Quaternion();
  applyDragDeltaQuaternion(q, 100, 0, 0.01);
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  assert.ok(forward.x > 0.8 && Math.abs(forward.y) < 1e-6);
});

test('MoshiOrbCore enforces spherical liquid-glass geometry, mobile-safe GLSL, and camera clearance', () => {
  const src = fs.readFileSync(path.resolve('src/components/MoshiOrbCore.tsx'), 'utf8');

  // Zero cube/box primitives
  assert.equal(/\bBoxGeometry\b/.test(src), false, 'MoshiOrbCore must not use BoxGeometry');

  // Physical glass outer shell + pointer capture/release
  assert.ok(src.includes('MeshPhysicalMaterial'), 'Expected MeshPhysicalMaterial outer glass shell');
  assert.ok(src.includes('setPointerCapture'), 'Expected setPointerCapture for drag rotation');
  assert.ok(src.includes('releasePointerCapture'), 'Expected releasePointerCapture on drag end');

  // Camera clearance for outer orbital reticle rings (max r ≈ 3.01) at fov=34
  assert.ok(src.includes('const CAMERA_Z = 10.6;'), 'Expected CAMERA_Z = 10.6 for Reactor v2');
  const halfHeight = 10.6 * Math.tan(THREE.MathUtils.degToRad(34 / 2));
  assert.ok(halfHeight > 3.05, `Expected visible half-height > 3.05, got ${halfHeight}`);

  // Dotted holographic continents + selective bloom pipeline present
  assert.ok(src.includes('CONTINENT_ROWS'), 'Expected Reactor v2 continent mask');
  assert.ok(src.includes('WebGLRenderTarget'), 'Expected selective bloom render targets');

  // Adaptive mobile GPU budget + no post-release snap-back
  assert.ok(src.includes('isConstrainedDevice'), 'Expected adaptive device performance budget');
  assert.equal(src.includes('slerp(_identityQuat'), false, 'Reactor drag must not snap back to identity quaternion');

  // All GLSL pow(...) calls must clamp the base with max(..., 0.0001) for Adreno/Mali safety
  const powLines = src
    .split('\n')
    .filter((line) => /\bpow\(/.test(line) && !line.trim().startsWith('*'));
  assert.ok(powLines.length >= 4, 'Expected shader pow() expressions');
  for (const line of powLines) {
    assert.ok(line.includes('pow(max('), `Unclamped pow() found: ${line.trim()}`);
  }
});
