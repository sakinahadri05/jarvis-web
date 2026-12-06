import { ShaderMaterial, SRGBColorSpace, TextureLoader, Vector2 } from "three";

// Globe surface that blends the day texture with city lights on the night side,
// based on where the sun actually is right now.

const vertexShader = /* glsl */ `
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  #define PI 3.141592653589793
  uniform sampler2D dayTexture;
  uniform sampler2D nightTexture;
  uniform vec2 sunPosition;   // (lng, lat) of the point where the sun is overhead
  uniform vec2 globeRotation; // (lng, lat) the camera looks at
  varying vec3 vNormal;
  varying vec2 vUv;

  float toRad(in float a) { return a * PI / 180.0; }

  vec3 polarToCartesian(in vec2 c) {
    float theta = toRad(90.0 - c.x);
    float phi = toRad(90.0 - c.y);
    return vec3(sin(phi) * cos(theta), cos(phi), sin(phi) * sin(theta));
  }

  void main() {
    float invLon = toRad(globeRotation.x);
    float invLat = -toRad(globeRotation.y);
    mat3 rotX = mat3(1, 0, 0, 0, cos(invLat), -sin(invLat), 0, sin(invLat), cos(invLat));
    mat3 rotY = mat3(cos(invLon), 0, sin(invLon), 0, 1, 0, -sin(invLon), 0, cos(invLon));
    vec3 sun = rotX * rotY * polarToCartesian(sunPosition);
    float light = dot(normalize(vNormal), normalize(sun));
    vec4 day = texture2D(dayTexture, vUv);
    vec4 night = texture2D(nightTexture, vUv);
    // Slightly lift the city lights and keep a soft twilight band.
    night.rgb *= 1.35;
    float blend = smoothstep(-0.12, 0.12, light);
    gl_FragColor = mix(night, day, blend);
    #include <colorspace_fragment>
  }
`;

export function createEarthMaterial(): ShaderMaterial {
  const loader = new TextureLoader();
  const load = (url: string) => {
    const t = loader.load(url);
    t.colorSpace = SRGBColorSpace;
    return t;
  };
  return new ShaderMaterial({
    uniforms: {
      dayTexture: { value: load("/globe/earth-blue-marble.jpg") },
      nightTexture: { value: load("/globe/earth-night.jpg") },
      sunPosition: { value: new Vector2(...sunPosition()) },
      globeRotation: { value: new Vector2() },
    },
    vertexShader,
    fragmentShader,
  });
}

/** [lng, lat] of the subsolar point (good to well under a degree). */
export function sunPosition(date = new Date()): [number, number] {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = (date.getTime() - start) / 86_400_000;
  const b = (2 * Math.PI * (day - 81)) / 364;
  const equationOfTime = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b); // minutes
  const declination = -23.44 * Math.cos(((2 * Math.PI) / 365) * (day + 10));
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  let lng = (12 - utcHours - equationOfTime / 60) * 15;
  lng = ((((lng + 180) % 360) + 360) % 360) - 180;
  return [lng, declination];
}
