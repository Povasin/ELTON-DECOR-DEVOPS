import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { RefObject } from "react"

export function CatalogIcon({ name }: { name: string }) {
  return <svg className="icon" aria-hidden="true"><use href={"#icon-" + name} /></svg>
}

export function useCatalogOptions(
  open: boolean,
  control: RefObject<HTMLDivElement | null>,
  options: RefObject<HTMLDivElement | null>,
  onClose: () => void,
) {
  useLayoutEffect(() => {
    if (!open) return
    const bounds = control.current
    const panel = options.current
    if (!bounds || !panel) return

    function position() {
      if (!bounds || !panel) return
      const rectangle = bounds.getBoundingClientRect()
      const topbar = document.querySelector(".topbar.is-fixed")
      const topOffset = topbar?.getBoundingClientRect().bottom ?? 0
      const above = Math.max(0, rectangle.top - topOffset - 8)
      const below = Math.max(0, window.innerHeight - rectangle.bottom - 8)
      const opensAbove = below < Math.min(panel.scrollHeight + 2, 196) && above > below
      panel.toggleAttribute("data-above", opensAbove)
      panel.style.setProperty("--options-room", (opensAbove ? above : below) + "px")
    }

    position()
    window.addEventListener("scroll", position, { passive: true })
    window.addEventListener("resize", position)
    return () => {
      window.removeEventListener("scroll", position)
      window.removeEventListener("resize", position)
    }
  }, [open, control, options])

  useEffect(() => {
    if (!open) return

    function closeOutside(event: Event) {
      if (event.target instanceof Node && !control.current?.contains(event.target)) onClose()
    }

    document.addEventListener("pointerdown", closeOutside)
    document.addEventListener("focusin", closeOutside)
    return () => {
      document.removeEventListener("pointerdown", closeOutside)
      document.removeEventListener("focusin", closeOutside)
    }
  }, [open, control, onClose])
}

export type CatalogOption = { value: string; label: string }

type SelectProps = {
  id: string
  label: string
  labelClassName?: string
  value: string
  options: readonly CatalogOption[]
  open: boolean
  onOpen: () => void
  onClose: () => void
  onChange: (value: string) => void
  clearOnRepeat?: boolean
}

export function CatalogSelect({
  id, label, labelClassName, value, options, open, onOpen, onClose, onChange, clearOnRepeat,
}: SelectProps) {
  const control = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const [active, setActive] = useState(0)
  const selected = Math.max(0, options.findIndex((option) => option.value === value))
  useCatalogOptions(open, control, list, onClose)

  useLayoutEffect(() => {
    if (!open) return
    const container = list.current
    const item = container?.children[active]
    if (!(item instanceof HTMLElement) || !container) return
    if (item.offsetTop < container.scrollTop) container.scrollTop = item.offsetTop
    const bottom = item.offsetTop + item.offsetHeight
    if (bottom > container.scrollTop + container.clientHeight) container.scrollTop = bottom - container.clientHeight
  }, [active, open])

  function show(index = selected) {
    setActive(index)
    onOpen()
  }

  function choose(index: number) {
    const option = options[index]
    if (!option) return
    onChange(clearOnRepeat && option.value === value ? "" : option.value)
    onClose()
    toggle.current?.focus({ preventScroll: true })
  }

  return (
    <>
      <label id={id + "-label"} className={labelClassName} htmlFor={id + "-toggle"}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} hidden>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <div className="select-control" ref={control}>
        <button
          className="select-toggle"
          id={id + "-toggle"}
          ref={toggle}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={id + "-options"}
          aria-labelledby={id + "-label " + id + "-value"}
          aria-activedescendant={open ? id + "-option-" + active : undefined}
          onClick={() => open ? onClose() : show()}
          onKeyDown={(event) => {
            const { key } = event
            if (key === "Home" || key === "End" || key === "ArrowDown" || key === "ArrowUp") {
              event.preventDefault()
              if (key === "Home" || key === "End") show(key === "Home" ? 0 : options.length - 1)
              else if (!open) show()
              else setActive((index) => Math.max(0, Math.min(options.length - 1, index + (key === "ArrowDown" ? 1 : -1))))
            } else if (open && (key === "Enter" || key === " " || key === "Escape")) {
              event.preventDefault()
              if (key === "Escape") onClose()
              else choose(active)
            } else if (open && key === "Tab") {
              onClose()
            }
          }}
        >
          <span id={id + "-value"}>{options[selected]?.label}</span>
          <CatalogIcon name="down" />
        </button>
        <div className="catalog-options" id={id + "-options"} role="listbox" aria-labelledby={id + "-label"} ref={list} hidden={!open}>
          {options.map((option, index) => (
            <div
              key={option.value}
              className="select-option"
              id={id + "-option-" + index}
              role="option"
              aria-selected={value === option.value}
              data-active={open && active === index ? "" : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
            >
              <span>{option.label}</span>
              <CatalogIcon name="check" />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
