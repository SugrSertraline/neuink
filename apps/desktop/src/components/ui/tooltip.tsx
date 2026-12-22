import * as React from "react"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { HOVER_SURFACE_CLASS, HOVER_TIMING, useHoverOpenState } from './hover-interactions'
import { ViewportOverlay } from './viewport-overlay'

const TooltipOpenContext = React.createContext({ show: () => {}, interactive: true })
let dismissActiveTooltip: (() => void) | undefined

function TooltipProvider({
  delayDuration = HOVER_TIMING.tooltip,
  skipDelayDuration = HOVER_TIMING.skip,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
      {...props}
    />
  )
}

function Tooltip({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const state = useHoverOpenState({ open: controlledOpen, defaultOpen, onOpenChange })
  // Immediate pointer opens bypass Radix's delayed-open path. Keep one owner
  // even when a keyboard tooltip is active or the pointer skips a leave event.
  const change = React.useRef(state.onOpenChange)
  change.current = state.onOpenChange
  React.useLayoutEffect(() => {
    if (!state.open) return
    const dismiss = () => change.current(false)
    dismissActiveTooltip?.()
    dismissActiveTooltip = dismiss
    return () => { if (dismissActiveTooltip === dismiss) dismissActiveTooltip = undefined }
  }, [state.open])
  return <TooltipOpenContext.Provider value={{ show: state.show, interactive: !props.disableHoverableContent }}>
    <TooltipPrimitive.Root data-slot="tooltip" {...props} open={state.open} onOpenChange={state.onOpenChange} />
  </TooltipOpenContext.Provider>
}

const TooltipTrigger = React.forwardRef<React.ElementRef<typeof TooltipPrimitive.Trigger>, React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Trigger>>(function TooltipTrigger({
  onPointerMove,
  ...props
}, ref) {
  const { show } = React.useContext(TooltipOpenContext)
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} ref={ref}
    onPointerMove={(event) => {
      onPointerMove?.(event)
      if (!event.defaultPrevented && event.pointerType !== 'touch') {
        show()
        // Opening is synchronous; do not also start Radix's delayed-open timer.
        event.preventDefault()
      }
    }} />
})

function TooltipContent({
  className,
  sideOffset = 6,
  collisionPadding = 8,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const { interactive } = React.useContext(TooltipOpenContext)
  return (
    <TooltipPrimitive.Portal>
      <ViewportOverlay enabled layer="tooltip" interactive={interactive}>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        hideWhenDetached
        className={cn(
          HOVER_SURFACE_CLASS,
          "inline-flex w-fit max-w-[min(20rem,var(--radix-tooltip-content-available-width))] max-h-[var(--radix-tooltip-content-available-height)] items-center gap-1.5 overflow-hidden whitespace-normal [overflow-wrap:anywhere] rounded-md px-2.5 py-1.5 text-xs leading-4 shadow-sm has-data-[slot=kbd]:pr-1.5 **:data-[slot=kbd]:rounded-sm",
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow asChild width={10} height={5}>
          <svg viewBox="0 0 10 5" className="overflow-visible fill-popover stroke-border">
            <path d="M0 -1 5 4 10 -1" strokeLinejoin="round" />
          </svg>
        </TooltipPrimitive.Arrow>
      </TooltipPrimitive.Content>
      </ViewportOverlay>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
