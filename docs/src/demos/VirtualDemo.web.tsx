/* eslint-disable react-hooks/refs -- Floating UI exposes callback refs and computed styles for rendering. */
import { offset, shift, useFloating } from '@rnports/floating-ui';
import type { PointerEvent } from 'react';

import { DemoCard, DemoWindow, demoStyles } from './ui';

const middleware = [offset(10), shift({ crossAxis: true, padding: 8 })];

export default function VirtualDemo() {
  const floating = useFloating({ placement: 'bottom-start', middleware });

  function placePointer(clientX: number, clientY: number) {
    floating.refs.setReference({
      getBoundingClientRect: () => ({
        x: clientX,
        y: clientY,
        left: clientX,
        top: clientY,
        right: clientX,
        bottom: clientY,
        width: 0,
        height: 0,
      }),
    });
  }

  function onPointer({ clientX, clientY }: PointerEvent<HTMLButtonElement>) {
    placePointer(clientX, clientY);
  }

  return (
    <DemoCard
      title="Virtual"
      description="Use the pointer as a virtual anchor so the popover follows it."
    >
      <DemoWindow hint="Move the pointer or click inside the demo window">
        <button
          type="button"
          data-testid="virtual-stage"
          aria-label="Virtual anchor demo"
          style={{
            position: 'relative',
            display: 'block',
            width: '100%',
            height: demoStyles.stage.height,
            overflow: 'hidden',
            backgroundColor: demoStyles.stage.backgroundColor,
            border: 0,
            cursor: 'crosshair',
            color: '#7253c9',
            fontSize: 30,
            outlineOffset: -3,
          }}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => floating.refs.setReference(null)}
          onBlur={() => floating.refs.setReference(null)}
          onClick={(event) => {
            if (event.detail !== 0) return;
            const { x, y, width, height } = event.currentTarget.getBoundingClientRect();
            placePointer(x + width / 2, y + height / 2);
          }}
        >
          <span aria-hidden>+</span>
          <span
            ref={floating.refs.setFloating}
            style={{
              ...floating.floatingStyles,
              backgroundColor: demoStyles.popover.backgroundColor,
              borderRadius: demoStyles.popover.borderRadius,
              padding: '7px 9px',
              color: '#fff',
              fontSize: 12,
              fontWeight: 700,
              pointerEvents: 'none',
              visibility:
                floating.elements.reference && floating.isPositioned ? 'visible' : 'hidden',
            }}
          >
            Pointer
          </span>
        </button>
      </DemoWindow>
    </DemoCard>
  );
}
