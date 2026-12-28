varying vec2 vUv;
uniform float time;
uniform float dark;
uniform vec2 pointer;
uniform float activity;

float glow(float d, float width) {
    return exp(-d * d / (width * width));
}

void main() {
    vec2 p = (vUv - 0.5) * vec2(4.0, 2.8);
    float t = time + 0.32 * pointer.x;
    float x = p.x;
    float y = p.y;
    float bend = (0.22 + 0.09*activity) * sin(1.8*x + t) + 0.085 * sin(3.8*x - t*1.4);
    float wave = y - bend + 0.13 - 0.16 * sin(t*1.5) + 0.16*pointer.y;
    float crest = glow(wave, 0.23);

    // Deform the silhouette where the sheet meets the droplet.
    vec2 q = p;
    q.x += 0.046*sin(y*4.1 + t) - x*crest*0.08;
    q.y += 0.043*sin(4.*x - 1.45*t) + 0.033*sin(3.*x + y*3. + t);
    float radius = length(q);
    float z = sqrt(max(0., 1. - dot(q, q)));

    // Reflect a broad overhead light and a narrow highlight off the curved surface.
    vec2 slope = q + z * vec2(
        0.16*sin(y*4.8 + 2.*x - t) + 0.11*cos(x*4. + 2.*t),
        0.16*cos(x*3.2 + y*2. + t*1.3) + 0.27*crest*sin(x*2. + t) + 0.1*sin(5.*y-t)
    );
    vec3 normal = normalize(vec3(slope, z));
    vec3 reflection = reflect(vec3(0.,0.,-1.), normal);
    float horizon = normal.y + 0.19*normal.x + pointer.y * 0.12;
    vec3 violet = vec3(0.48, 0.47, 0.9);
    vec3 pearl = mix(vec3(0.84,0.87,0.98), vec3(0.60,0.62,0.90), dark);
    vec3 shade = mix(vec3(0.065,0.067,0.155), vec3(0.32,0.31,0.53), smoothstep(-0.12,0.85,-horizon));
    vec3 color = mix(shade, pearl, smoothstep(0.02,0.68,horizon));
    color += vec3(0.24,0.26,0.37)*glow(horizon-0.43,0.09)*smoothstep(-0.4,0.8,normal.x);
    float highlight = horizon - 0.79 + 0.18*normal.x*normal.x;
    color += vec3(0.48)*glow(highlight,0.043)*glow(normal.x+0.1,0.55);
    color += vec3(0.16,0.14,0.27)*glow(reflection.y + 0.24,0.14)*glow(reflection.x+0.52,0.6);
    float underside = horizon + 0.8 - 0.07*sin(7.*normal.x + t);
    color = mix(color, violet, smoothstep(-0.1,0.16,-underside));
    color += vec3(0.28,0.42,0.5)*glow(underside,0.075);

    // A moving liquid seam refracts the studio lights into thin colored edges.
    float lens = wave + z*(0.15*sin(3.*x-t*1.2) + 0.09*sin(5.*y+2.*x+t));
    vec3 ice = vec3(0.39,0.83,1.0);
    vec3 rose = vec3(1.0,0.66,0.79);
    vec3 prism = mix(ice, rose, 0.5+0.5*sin(4.*x+3.*y+t));
    float width = 0.015 + 0.036*z;
    float shine = 0.5 + 0.5*cos(3.5*x + t);
    color *= 1. - 0.32*glow(lens-0.045,0.065);
    color += prism * (0.19+0.53*shine)*glow(lens,width);
    color += vec3(0.65,0.72,0.95)*shine*glow(lens+0.018,0.014);
    color += mix(violet,prism,0.45)*0.33*glow(lens+0.14,0.14);
    float fold = wave + 0.29 + z*(0.22*sin(x*2.6+t)+0.18*cos(3.*y+t));
    color += prism*(0.09 + 0.24*shine)*glow(fold,0.031+0.025*z);
    color += violet*0.34*glow(fold-0.1,0.10);
    float rim = smoothstep(0.81,1.,radius);
    color = mix(color, mix(violet,prism,0.48),rim*0.55);
    color += prism*0.37*glow(radius-0.974,0.018);
    float mask = 1. - smoothstep(0.989,1.008,radius);

    // The translucent edges of the wave fade into the page.
    float falloff = 1. - smoothstep(1.05,2.0,abs(x));
    float ribbon = 0.82*glow(wave,0.045) + 0.65*glow(wave+0.16,0.17)
        + 0.27*glow(fold,0.04);
    float halo = glow(radius-1.,0.14);
    float alpha = 0.32*ribbon*falloff + 0.17*halo;
    vec3 mist = mix(violet, prism, 0.55*glow(wave,0.05));
    gl_FragColor = vec4(mix(mist*alpha, min(color, 1.), mask), mix(alpha,1.,mask));
}
