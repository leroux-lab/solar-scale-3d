import * as THREE from 'three';

// Solar System Scope, CC BY 4.0. See README for sources and credits.
const loader = new THREE.ImageLoader();
const surfaces = {
  earth: 'earth_daymap', moon: 'moon', mars: 'mars', mercury: 'mercury',
  venus: 'venus_atmosphere', jupiter: 'jupiter', saturn: 'saturn',
  uranus: 'uranus', neptune: 'neptune', sun: 'sun',
};

function loadMap(name, target = new THREE.Texture(), colorSpace = THREE.SRGBColorSpace) {
  const url = new URL(`./textures/${name}.jpg`, import.meta.url);
  loader.load(url.href, image => {
    target.image = image;
    target.wrapS = THREE.RepeatWrapping;
    target.colorSpace = colorSpace;
    target.needsUpdate = true;
  });
  return target;
}

export function upgradeMaps(id, maps) {
  if (!surfaces[id]) return maps;
  // Keep the canvas visible until the local photograph or illustration decodes.
  loadMap(surfaces[id], maps.map);
  maps.bumpMap = maps.roughnessMap = null;
  if (id === 'earth') {
    maps.cloudAlpha = loadMap('earth_clouds', new THREE.Texture(), THREE.NoColorSpace);
    maps.night = loadMap('earth_nightmap');
  }
  return maps;
}

export function addSky(scene) {
  const sky = loadMap('stars_milky_way');
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.backgroundIntensity = 0.65;
  scene.backgroundRotation.z = 0.38;
}

// Both shader effects use the same directional light as the shaded surfaces.
export function shadeEarth(mat, night) {
  mat.emissiveMap = night;
  mat.emissive.setRGB(1.7, 1.3, 0.9);
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      float sun = dot(normal, directionalLights[0].direction);
      totalEmissiveRadiance *= 1.0 - smoothstep(-0.22, 0.08, sun);
      float rim = pow(1.0 - max(0.0, dot(normal, normalize(vViewPosition))), 3.0);
      totalEmissiveRadiance += vec3(0.08, 0.35, 0.88) * rim * smoothstep(-0.4, 0.5, sun);
    `);
  };
}

export function ringTexture(fallback) {
  loader.load(new URL('./textures/rings.png', import.meta.url).href, image => {
    fallback.image = image;
    fallback.needsUpdate = true;
  });
  return fallback;
}

export function shadeRings(mat, radius) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.planetRadius = { value: radius };
    shader.fragmentShader = 'uniform float planetRadius;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
      vec3 p = (viewMatrix * vec4(modelMatrix[3].xyz, 1.0)).xyz + vViewPosition;
      vec3 lightDir = directionalLights[0].direction;
      float axial = dot(p, lightDir);
      float impact = length(p - axial * lightDir) / planetRadius;
      if (axial > 0.0) outgoingLight *= mix(0.09, 1.0, smoothstep(0.97, 1.03, impact));
      #include <opaque_fragment>
    `);
    shader.fragmentShader = 'uniform mat4 modelMatrix;\n' + shader.fragmentShader;
  };
}

export const stellarTime = { value: 0 };
export function shadeStar(mat) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.stellarTime = stellarTime;
    shader.fragmentShader = 'uniform float stellarTime;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>', `
      vec2 uvStar = vMapUv;
      uvStar.x += 0.002 * sin(uvStar.y * 100.0 + stellarTime * 0.6);
      vec3 base = texture2D(map, uvStar).rgb;
      vec3 granules = texture2D(map, uvStar * 3.0 + vec2(stellarTime * 0.003, 0.)).rgb;
      diffuseColor.rgb *= base * (1.12 + 0.55 * granules);
    `);
  };
}
