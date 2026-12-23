declare module 'mmd-parser' {
  export interface PmxVertex {
    position: [number, number, number];
    normal: [number, number, number];
    uv: [number, number];
    skinIndices: number[];
    skinWeights: number[];
  }

  export interface PmxFace {
    indices: [number, number, number];
  }

  export interface PmxMaterial {
    name: string;
    englishName?: string;
    diffuse: [number, number, number, number];
    specular: [number, number, number];
    shininess: number;
    ambient: [number, number, number];
    flag: number;
    edgeColor: [number, number, number, number];
    edgeSize: number;
    textureIndex: number;
    envTextureIndex: number;
    envFlag: number;
    toonFlag: number;
    toonIndex: number;
    faceCount: number;
  }

  export interface PmxBone {
    name: string;
    englishName?: string;
    position: [number, number, number];
    parentIndex: number;
    flag?: number;
  }

  export interface PmxParseOutput {
    metadata: {
      vertexCount: number;
      faceCount: number;
      textureCount: number;
      materialCount: number;
      boneCount: number;
      modelName?: string;
    };
    vertices: PmxVertex[];
    faces: PmxFace[];
    textures: string[];
    materials: PmxMaterial[];
    bones: PmxBone[];
  }

  export class Parser {
    parsePmx(buffer: ArrayBuffer): PmxParseOutput;
  }
}
