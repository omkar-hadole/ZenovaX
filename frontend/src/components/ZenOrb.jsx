import { memo, useEffect, useRef } from 'react';

const SIZE = 232;
const RADIUS = 80;
const FOLLOW_DISTANCE = 26;
const SEGMENTS = 144;
const RINGS = 106;
const directions = Array.from({ length: SEGMENTS }, (_, index) => {
    const angle = index * 2 * Math.PI / SEGMENTS;
    return { x: Math.cos(angle), y: Math.sin(angle) };
});

function drawOrb(ctx, phase, energy, dark, hover) {
    const half = SIZE / 2;
    ctx.clearRect(-half, -half, SIZE, SIZE);
    ctx.save();
    const ink = ctx.createLinearGradient(-22, -74, 22, 76);
    ink.addColorStop(0, dark ? '#94aaff' : '#595BCC');
    ink.addColorStop(0.46, dark ? '#627bff' : '#7A79E6');
    ink.addColorStop(0.71, dark ? '#9676bd' : '#7A79E6');
    ink.addColorStop(1, dark ? '#fc9484' : '#9A83D9');
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 0.62;
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';

    // Relax from folded silk to a nearly round shell, then gather again.
    const fold = 0.5 + 0.5 * Math.cos(phase * 1.1);
    const ripple = 0.14 + 0.86 * fold + 0.12 * energy;
    const tilt = 0.4 * Math.sin(phase * 0.9) + 0.48 * hover.x;
    const twist = Math.sin(phase * 0.72 + 0.8);
    const drift = phase * 1.25 + hover.y * 0.55;
    // Project slices of a sphere. Their spacing tightens along folds,
    // so the same strokes also create the highlights at the silhouette.
    for (let ring = 1; ring < RINGS; ring++) {
        const latitude = Math.PI * ring / RINGS;
        const radius = Math.sin(latitude);
        const depth = Math.cos(latitude);
        const offset = depth * (0.57 + 0.08 * twist);
        const turn = depth * (3.5 - 0.9 * fold) + drift;
        ctx.beginPath();
        for (const direction of directions) {
            const x = direction.x * radius;
            const y = direction.y * radius;
            const wave = Math.sin(5.4 * x + 0.6 * y + 1.65 * depth + drift - 1.15);
            const edge = Math.sin(4 * y - 1.3 * x + turn);
            const u = x + 0.065 * ripple * edge + 0.075 * fold * x + offset * (0.43 * tilt + 0.36 * y);
            const v = y * (1 - 0.28 * fold) + 0.18 * ripple * wave
                + 0.055 * ripple * edge + offset * (0.21 * twist + 0.48 * Math.sin(3.5 * x + turn - 1.4));
            // The near side of the mesh reaches farther toward the pointer.
            const pull = (0.075 + 0.065 * depth) * (1 + x * hover.x + y * hover.y);
            ctx.lineTo(RADIUS * (u + pull * hover.x), RADIUS * (v + pull * hover.y));
        }
        ctx.closePath();
        ctx.globalAlpha = (1 + 0.3 * hover.strength) * (dark ? 0.21 : 0.62) * radius ** 2 * (depth < 0 ? 0.48 : 1);
        ctx.stroke();
        // Layer translucent color behind the mesh so overlapping folds
        // retain their depth on the light background.
        if (!dark && ring % 3 === 0) {
            ctx.globalCompositeOperation = 'destination-over';
            ctx.globalAlpha = 0.012;
            ctx.fill();
            ctx.globalCompositeOperation = 'source-over';
        }
    }
    // Soften only the light gathered along the folds.
    ctx.globalAlpha = dark ? 0.5 : 0.16;
    ctx.filter = `blur(${2.3 * ctx.canvas.width / SIZE}px)`;
    ctx.drawImage(ctx.canvas, -half, -half, SIZE, SIZE);
    ctx.restore();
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
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const resolution = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = canvas.height = Math.round(SIZE * resolution);
        ctx.setTransform(resolution, 0, 0, resolution, canvas.width / 2, canvas.height / 2);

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
            drawOrb(ctx, phase, energy, isDark, hover);
            frame = requestAnimationFrame(animate);
        }

        function updatePlayback() {
            cancelAnimationFrame(frame);
            lastTime = undefined;
            if (!visible || document.hidden || reducedMotion.matches) {
                releasePointer();
                Object.assign(hover, pointer);
                canvas.style.transform = '';
                if (visible && !document.hidden) drawOrb(ctx, phase, energy, isDark, hover);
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
        <div ref={areaRef} className="size-[232px] -my-4 shrink-0">
            <canvas ref={canvasRef} aria-hidden="true" className="size-full pointer-events-none" />
        </div>
    );
});
