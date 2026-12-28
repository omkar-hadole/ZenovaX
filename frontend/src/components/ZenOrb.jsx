import { memo, useEffect, useRef } from 'react';
import { Camera, Mesh, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer } from 'three';
import fragmentShader from './ZenOrb.frag?raw';

const RADIUS = 80;
const FOLLOW_DISTANCE = 26;

function createOrb(canvas) {
    const context = canvas.getContext('webgl2', { alpha: true, powerPreference: 'low-power' });
    if (!context) {
        // A pearl silhouette for browsers with hardware acceleration disabled.
        canvas.style.background = 'radial-gradient(ellipse 82px 80px at center, #524a9b, #7A79E6 60%, #c9cdff 90%, transparent)';
        return null;
    }

    const renderer = new WebGLRenderer({ canvas, context, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(320, 224, false);
    const scene = new Scene();
    const camera = new Camera();
    const geometry = new PlaneGeometry(2, 2);
    const uniforms = {
        time: { value: 0 },
        dark: { value: 0 },
        pointer: { value: new Vector2() },
        activity: { value: 0 },
    };
    const material = new ShaderMaterial({
        uniforms,
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = vec4(position.xy, 0.0, 1.0);
            }
        `,
        fragmentShader,
    });
    scene.add(new Mesh(geometry, material));

    return {
        draw(phase, energy, dark, hover) {
            uniforms.time.value = phase;
            uniforms.dark.value = dark ? 1 : 0;
            uniforms.pointer.value.set(hover.x, hover.y);
            uniforms.activity.value = energy + 0.22 * hover.strength;
            renderer.render(scene, camera);
        },
        dispose() {
            geometry.dispose();
            material.dispose();
            renderer.dispose();
        },
    };
}

export default memo(function ZenOrb({ isTyping, isThinking, isDark }) {
    const areaRef = useRef(null);
    const canvasRef = useRef(null);
    const target = useRef(0);
    useEffect(() => {
        target.current = isThinking ? 1 : isTyping ? 0.45 : 0;
    }, [isTyping, isThinking]);

    useEffect(() => {
        const area = areaRef.current;
        const canvas = canvasRef.current;
        const orb = createOrb(canvas);
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        let visible = false;
        let frame;
        let lastTime;
        let phase = 0;
        let energy = 0;

        const pointer = { x: 0, y: 0, strength: 0 };
        const hover = { ...pointer };

        function trackPointer(event) {
            if (reducedMotion.matches) return;
            // Measure the stationary wrapper so moving the canvas cannot move its own target.
            const rect = area.getBoundingClientRect();
            const x = (event.clientX - rect.left - rect.width / 2) / RADIUS;
            const y = (event.clientY - rect.top - rect.height / 2) / RADIUS;
            const scale = Math.max(1, Math.hypot(x, y));
            pointer.strength = 1;
            pointer.x = x / scale;
            pointer.y = y / scale;
        }

        function releasePointer() {
            pointer.x = pointer.y = pointer.strength = 0;
        }

        function animate(now) {
            const elapsed = Math.min((now - (lastTime ?? now)) / 1000, 0.05);
            lastTime = now;
            energy += (target.current - energy) * (1 - Math.exp(-elapsed * 4));
            const ease = 1 - Math.exp(-elapsed * (pointer.strength ? 10 : 4.5));
            hover.x += (pointer.x - hover.x) * ease;
            hover.y += (pointer.y - hover.y) * ease;
            hover.strength += (pointer.strength - hover.strength) * ease;
            if (hover.strength > 0.001) {
                canvas.style.transform = `translate3d(${hover.x * FOLLOW_DISTANCE}px, ${hover.y * FOLLOW_DISTANCE}px, 0)`;
            } else if (canvas.style.transform) {
                canvas.style.transform = '';
            }
            phase += elapsed * (0.69 + 0.56 * energy);
            orb?.draw(phase, energy, isDark, hover);
            frame = requestAnimationFrame(animate);
        }

        function updatePlayback() {
            cancelAnimationFrame(frame);
            lastTime = undefined;
            if (!visible || document.hidden || reducedMotion.matches) {
                releasePointer();
                Object.assign(hover, pointer);
                canvas.style.transform = '';
                if (visible && !document.hidden) orb?.draw(phase, energy, isDark, hover);
                return;
            }
            frame = requestAnimationFrame(animate);
        }

        const observer = new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            updatePlayback();
        });
        observer.observe(area);
        area.addEventListener('pointermove', trackPointer);
        area.addEventListener('pointerleave', releasePointer);
        area.addEventListener('pointercancel', releasePointer);
        window.addEventListener('blur', releasePointer);
        document.addEventListener('visibilitychange', updatePlayback);
        reducedMotion.addEventListener('change', updatePlayback);
        return () => {
            observer.disconnect();
            orb?.dispose();
            area.removeEventListener('pointermove', trackPointer);
            area.removeEventListener('pointerleave', releasePointer);
            area.removeEventListener('pointercancel', releasePointer);
            window.removeEventListener('blur', releasePointer);
            document.removeEventListener('visibilitychange', updatePlayback);
            reducedMotion.removeEventListener('change', updatePlayback);
            cancelAnimationFrame(frame);
        };
    }, [isDark]);

    return (
        <div ref={areaRef} className="relative size-[232px] -my-4 shrink-0">
            <canvas ref={canvasRef} aria-hidden="true" className="absolute top-1 -left-11 h-[224px] w-[320px] max-w-none pointer-events-none" />
        </div>
    );
});
