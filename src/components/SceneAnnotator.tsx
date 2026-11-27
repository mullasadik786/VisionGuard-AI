import { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import type { SceneManifest, SceneObject } from '../types';

interface SceneAnnotatorProps {
  scene: SceneManifest;
  showBoxes: boolean;
  highlightObjectIds?: string[];
  onSelectObject?: (obj: SceneObject) => void;
}

export function SceneAnnotator({
  scene,
  showBoxes,
  highlightObjectIds,
  onSelectObject,
}: SceneAnnotatorProps) {
  const [imgError, setImgError] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const width = scene.dimensions?.width || 1280;
  const height = scene.dimensions?.height || 720;

  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-900">
      {!imgError ? (
        <img
          src={scene.imageUrl}
          alt={`Synthetic industrial scene ${scene.sceneId} (${scene.difficulty})`}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="block w-full h-auto select-none"
        />
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center bg-slate-900 text-slate-400 gap-2">
          <ImageIcon className="w-8 h-8" />
          <span className="text-sm font-medium">{scene.sceneId}</span>
        </div>
      )}

      {showBoxes && !imgError && (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="absolute inset-0 w-full h-full pointer-events-auto"
        >
          {scene.objects.map((obj) => {
            const isHighlighted = highlightObjectIds?.includes(obj.id);
            const hasFilter = highlightObjectIds && highlightObjectIds.length > 0;
            if (hasFilter && !isHighlighted) return null;

            const isHovered = hoveredId === obj.id;
            const stroke = !obj.visible
              ? '#f43f5e'
              : isHighlighted
                ? '#22c55e'
                : obj.category === 'worker'
                  ? '#38bdf8'
                  : obj.category === 'forklift'
                    ? '#f97316'
                    : obj.category === 'spill'
                      ? '#eab308'
                      : '#cbd5e1';

            return (
              <g
                key={obj.id}
                onMouseEnter={() => setHoveredId(obj.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onSelectObject?.(obj)}
                className="cursor-pointer"
              >
                <rect
                  x={obj.bbox.x}
                  y={obj.bbox.y}
                  width={obj.bbox.w}
                  height={obj.bbox.h}
                  fill={isHovered ? `${stroke}22` : 'transparent'}
                  stroke={stroke}
                  strokeWidth={isHovered || isHighlighted ? 3 : 2}
                  strokeDasharray={!obj.visible ? '6 4' : undefined}
                />
                <rect
                  x={obj.bbox.x}
                  y={Math.max(0, obj.bbox.y - 20)}
                  width={Math.min(260, Math.max(90, obj.displayLabel.length * 7.5 + 48))}
                  height={20}
                  fill="#0f172a"
                  opacity="0.88"
                />
                <text
                  x={obj.bbox.x + 5}
                  y={Math.max(14, obj.bbox.y - 6)}
                  fill="#f8fafc"
                  fontSize="11"
                  fontFamily="monospace"
                  fontWeight="600"
                >
                  {obj.visualTag ? `${obj.visualTag} · ` : ''}
                  {obj.displayLabel} ({Math.round(obj.visibilityRatio * 100)}%)
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
