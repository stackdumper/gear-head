/** How mud looks, for the land and for the ruts in it alike: dark lumpy earth, puddles where it lies low, and wet water standing in deep ruts. Pieces of the shader in landview.ts. */
export const MUDDY = `
  /** Broken light on churned ground. */
  vec3 lumps(vec3 n, vec2 q, float bog, float pool){ if (bog < .02) return n; vec2 e = vec2(.012, 0.), u = q / 9.; float a = texture2D(grain, u).r + texture2D(grain, u * .43).a * 1.2; vec2 d = vec2(a - texture2D(grain, u + e).r - texture2D(grain, (u + e) * .43).a * 1.2, a - texture2D(grain, u + e.yx).r - texture2D(grain, (u + e.yx) * .43).a * 1.2);
    return normalize(n + (viewMatrix * vec4(d.x, 0., d.y, 0.)).xyz * (1.5 + 1.6 * min(1., vRut.x)) * bog * (1. - pool)); }
  /** The sky in puddles, and a dull gleam on wet earth. */
  vec3 shine(vec3 p, float pool, float bog, vec4 fine, vec4 wide){ vec3 ray = p - cameraPosition; float far = length(ray); vec3 v = ray / far; vec2 q = p.xz / 5.; float a = texture2D(grain, q + time * .01).g - .5, b = texture2D(grain, q.yx - time * .008).g - .5;
    vec3 n = normalize(vec3(a * .16, 1., b * .16)), r = reflect(v, n); r.y = abs(r.y); vec3 mirror = mix(skyLow, skyTop, pow(clamp(r.y * 1.7 + .02, 0., 1.), .5)); float f = .05 + .7 * pow(1. - max(dot(-v, n), 0.), 3.5);
    return mirror * f * pool * .8 + mirror * .05 * bog * (1. - pool) * smoothstep(.2, .9, fine.r) + skySun * pow(max(dot(r, skyDir), 0.), 160.) * pool; }`;
export const MUD_LOOK = `
          bog = vMud <= .004 && vRut.x + vRut.y < .02 ? 0. : smoothstep(.14, .36, vMud + ((wide.g - .5) * .95 + (fine.g - .5) * .5) * smoothstep(0., .12, vMud));
          if (bog > 0.) { float clod = fine.r * .55 + fine.a * .45, down = smoothstep(.05, .9, vRut.x); vec3 earth = mix(vec3(.050, .031, .018), vec3(.150, .098, .057), clod) * (.72 + .6 * wide.g);
            earth *= 1. - .42 * down; earth = mix(earth, vec3(.190, .125, .074) * (.65 + .6 * clod), smoothstep(.03, .3, vRut.y)); k = mix(k, earth, bog);
            pool = smoothstep(.60, .66, wide.g * .75 + vast.g * .1 + texture2D(grain, q / 47. + .7).g * .3) * smoothstep(.35, .75, vMud) * (1. - smoothstep(.02, .15, vRut.y)) * (1. - smoothstep(.05, .3, vRut.x));
            pool = max(pool, smoothstep(.55, .95, vRut.x + (fine.g - .5) * .5) * .85) * bog * smoothstep(.93, .97, vUp + pool * .06); k = mix(k, vec3(.075, .055, .036), pool * .75); }
          else if (vRut.x + vRut.y > .02) k *= 1. - .3 * smoothstep(.05, .5, vRut.x) + .12 * smoothstep(.03, .3, vRut.y);`;
