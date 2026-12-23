import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Parser as MmdParser } from 'mmd-parser';
import type { CharacterModelFormat } from './types';

export interface LoadedThreeCharacter {
  root: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  headBone: THREE.Object3D | null;
  spineBone: THREE.Object3D | null;
  format: CharacterModelFormat;
  summary: string;
  dispose: () => void;
}

const PEDESTAL_TOP_Y = -1.38;
const TARGET_MODEL_HEIGHT = 2.35;

function normalizeAndGroundModel(root: THREE.Group): void {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return;

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = Math.max(0.001, size.y);
  const scale = TARGET_MODEL_HEIGHT / height;
  root.scale.multiplyScalar(scale);

  root.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(root);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  root.position.x -= scaledCenter.x;
  root.position.z -= scaledCenter.z;
  root.position.y += PEDESTAL_TOP_Y - scaledBox.min.y;
  root.updateMatrixWorld(true);
}

function findRigBones(root: THREE.Object3D): {
  headBone: THREE.Object3D | null;
  spineBone: THREE.Object3D | null;
} {
  let headBone: THREE.Object3D | null = null;
  let spineBone: THREE.Object3D | null = null;
  root.traverse((obj) => {
    const name = obj.name.toLowerCase();
    if (!headBone && (name === 'head' || name === '頭' || name.includes('head'))) {
      headBone = obj;
    }
    if (
      !spineBone &&
      (name === 'upperbody' ||
        name === '上半身' ||
        name.includes('spine') ||
        name.includes('chest'))
    ) {
      spineBone = obj;
    }
  });
  return { headBone, spineBone };
}

function disposeObjectTree(root: THREE.Object3D, objectUrls: string[]): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.emissiveMap?.dispose();
        mat.dispose();
      }
    }
  });
  for (const url of objectUrls) {
    URL.revokeObjectURL(url);
  }
}

function buildCompanionTextureLookup(
  companionFiles: Record<string, ArrayBuffer>
): { lookup: Map<string, string>; createdUrls: string[] } {
  const lookup = new Map<string, string>();
  const createdUrls: string[] = [];

  for (const [rawName, buffer] of Object.entries(companionFiles)) {
    const base = rawName.split(/[\\/]/).pop()?.toLowerCase() ?? '';
    if (!base) continue;
    const blob = new Blob([buffer]);
    const url = URL.createObjectURL(blob);
    createdUrls.push(url);
    lookup.set(base, url);
    lookup.set(rawName.toLowerCase(), url);
  }

  return { lookup, createdUrls };
}

async function buildPmxModel(
  buffer: ArrayBuffer,
  companionFiles: Record<string, ArrayBuffer>
): Promise<{
  group: THREE.Group;
  summary: string;
  objectUrls: string[];
}> {
  const pmx = new MmdParser().parsePmx(buffer);
  const vertexCount = pmx.metadata.vertexCount;
  const faceCount = pmx.metadata.faceCount;

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const skinIndices = new Uint16Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);

  for (let i = 0; i < vertexCount; i++) {
    const v = pmx.vertices[i];
    positions[i * 3] = v.position[0];
    positions[i * 3 + 1] = v.position[1];
    positions[i * 3 + 2] = -v.position[2];

    normals[i * 3] = v.normal[0];
    normals[i * 3 + 1] = v.normal[1];
    normals[i * 3 + 2] = -v.normal[2];

    uvs[i * 2] = v.uv[0];
    uvs[i * 2 + 1] = 1 - v.uv[1];

    const idx = v.skinIndices ?? [];
    const wgt = v.skinWeights ?? [];
    for (let k = 0; k < 4; k++) {
      skinIndices[i * 4 + k] = k < idx.length ? idx[k] : 0;
      skinWeights[i * 4 + k] = k < wgt.length ? wgt[k] : 0;
    }
    const weightSum =
      skinWeights[i * 4] +
      skinWeights[i * 4 + 1] +
      skinWeights[i * 4 + 2] +
      skinWeights[i * 4 + 3];
    if (weightSum > 0 && Math.abs(weightSum - 1) > 1e-4) {
      for (let k = 0; k < 4; k++) skinWeights[i * 4 + k] /= weightSum;
    }
  }

  const indices = new Uint32Array(faceCount * 3);
  for (let i = 0; i < faceCount; i++) {
    const f = pmx.faces[i].indices;
    indices[i * 3] = f[0];
    indices[i * 3 + 1] = f[1];
    indices[i * 3 + 2] = f[2];
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const { lookup, createdUrls } = buildCompanionTextureLookup(companionFiles);
  const textureLoader = new THREE.TextureLoader();

  const resolveTexture = (texIdx: number): THREE.Texture | null => {
    if (texIdx < 0 || texIdx >= pmx.textures.length) return null;
    const rawPath = pmx.textures[texIdx];
    const base = rawPath.split(/[\\/]/).pop()?.toLowerCase() ?? '';
    const url = lookup.get(rawPath.toLowerCase()) ?? lookup.get(base);
    if (!url) return null;
    const tex = textureLoader.load(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = true;
    return tex;
  };

  const materials: THREE.Material[] = [];
  let indexOffset = 0;

  for (const m of pmx.materials) {
    const count = m.faceCount * 3;
    geometry.addGroup(indexOffset, count, materials.length);
    indexOffset += count;

    const map = resolveTexture(m.textureIndex);
    const diffuseColor = new THREE.Color(m.diffuse[0], m.diffuse[1], m.diffuse[2]);
    const opacity = typeof m.diffuse[3] === 'number' ? m.diffuse[3] : 1;
    const isDoubleSided = (m.flag & 0x01) !== 0;

    materials.push(
      new THREE.MeshStandardMaterial({
        name: m.name,
        color: map ? new THREE.Color('#ffffff') : diffuseColor,
        map,
        opacity,
        transparent: opacity < 0.99 || Boolean(map),
        alphaTest: map ? 0.08 : 0,
        roughness: 0.62,
        metalness: 0.06,
        side: isDoubleSided ? THREE.DoubleSide : THREE.FrontSide,
      })
    );
  }

  const bones: THREE.Bone[] = pmx.bones.map((b) => {
    const bone = new THREE.Bone();
    bone.name = b.name || b.englishName || 'bone';
    return bone;
  });

  const rootBones: THREE.Bone[] = [];
  pmx.bones.forEach((b, i) => {
    const bone = bones[i];
    if (b.parentIndex >= 0 && b.parentIndex < bones.length) {
      const parent = pmx.bones[b.parentIndex];
      bone.position.set(
        b.position[0] - parent.position[0],
        b.position[1] - parent.position[1],
        -(b.position[2] - parent.position[2])
      );
      bones[b.parentIndex].add(bone);
    } else {
      bone.position.set(b.position[0], b.position[1], -b.position[2]);
      rootBones.push(bone);
    }
  });

  const group = new THREE.Group();
  if (bones.length > 0) {
    const mesh = new THREE.SkinnedMesh(geometry, materials);
    rootBones.forEach((rb) => mesh.add(rb));
    mesh.bind(new THREE.Skeleton(bones));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  } else {
    const mesh = new THREE.Mesh(geometry, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return {
    group,
    summary: `${pmx.metadata.modelName || 'PMX Model'} (${vertexCount.toLocaleString()} verts, ${bones.length} bones)`,
    objectUrls: createdUrls,
  };
}

export async function loadThreeCharacterFromBuffer(params: {
  format: CharacterModelFormat;
  buffer: ArrayBuffer;
  displayName: string;
  companionFiles?: Record<string, ArrayBuffer>;
}): Promise<LoadedThreeCharacter> {
  const { format, buffer, displayName, companionFiles = {} } = params;

  if (format === 'glb' || format === 'vrm') {
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(buffer, '');
    const root = new THREE.Group();
    root.add(gltf.scene);
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    normalizeAndGroundModel(root);

    let mixer: THREE.AnimationMixer | null = null;
    if (gltf.animations && gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(gltf.scene);
      mixer.clipAction(gltf.animations[0]).play();
    }

    const { headBone, spineBone } = findRigBones(root);
    return {
      root,
      mixer,
      headBone,
      spineBone,
      format,
      summary: `${displayName} (.${format.toUpperCase()})`,
      dispose: () => {
        mixer?.stopAllAction();
        disposeObjectTree(root, []);
      },
    };
  }

  const built = await buildPmxModel(buffer, companionFiles);
  normalizeAndGroundModel(built.group);
  const { headBone, spineBone } = findRigBones(built.group);

  return {
    root: built.group,
    mixer: null,
    headBone,
    spineBone,
    format: 'pmx',
    summary: built.summary,
    dispose: () => disposeObjectTree(built.group, built.objectUrls),
  };
}
