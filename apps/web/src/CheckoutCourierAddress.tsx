import { useEffect, useRef, useState } from "react"
import type { KeyboardEvent } from "react"
import { getCheckoutAddressSuggestions } from "./customerAuthApi"

const nonBlank = String.raw`.*\S.*`
const listId = "checkout-address-suggestions"

type SuggestionResult = { query: string; suggestions: string[]; failed: boolean }

export function CheckoutCourierAddress({ disabled }: { disabled: boolean }) {
  const [value, setValue] = useState("")
  const [chosenAddress, setChosenAddress] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [result, setResult] = useState<SuggestionResult | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const normalized = value.trim()
  const eligible = normalized.length >= 3 && normalized.length <= 160 && normalized !== chosenAddress
  const query = open && !disabled && eligible ? normalized : null

  useEffect(() => {
    if (!query) return
    const request = new AbortController()
    const timer = window.setTimeout(() => {
      void getCheckoutAddressSuggestions(query, request.signal).then(({ suggestions }) => {
        if (!Array.isArray(suggestions)) throw new Error("Подсказки недоступны")
        if (!request.signal.aborted) setResult({ query, suggestions, failed: false })
      }).catch(() => {
        if (!request.signal.aborted) setResult({ query, suggestions: [], failed: true })
      })
    }, 300)
    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [query])

  const suggestions = result?.query === normalized ? result.suggestions : []
  const expanded = Boolean(query && suggestions.length)
  const activeOption = expanded && active >= 0 && active < suggestions.length ? `${listId}-${active}` : undefined

  useEffect(() => {
    if (activeOption) document.getElementById(activeOption)?.scrollIntoView({ block: "nearest" })
  }, [activeOption])

  function close() {
    setOpen(false)
    setActive(-1)
  }

  function choose(address: string) {
    setValue(address)
    setChosenAddress(address)
    setResult(null)
    close()
    field.current?.focus()
  }

  function useKeyboard(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Escape" && open) {
      event.preventDefault()
      close()
      return
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && suggestions.length) {
      event.preventDefault()
      setOpen(true)
      setActive(previous => {
        if (event.key === "ArrowDown") return previous < suggestions.length - 1 ? previous + 1 : 0
        return previous > 0 ? previous - 1 : suggestions.length - 1
      })
      return
    }
    if (event.key === "Enter" && expanded) {
      event.preventDefault()
      if (activeOption) choose(suggestions[active])
      else close()
    }
  }

  return (
    <div className="checkout-address-field">
      <label className="checkout-field" htmlFor="checkout-courier-address">Адрес доставки
        <input id="checkout-courier-address" name="courierAddress" autoComplete="off" placeholder="Город, улица, дом" pattern={nonBlank} required
          value={value} onChange={event => {
            setValue(event.target.value)
            setChosenAddress(null)
            setResult(null)
            setActive(-1)
            setOpen(true)
          }} ref={field} onFocus={() => setOpen(true)} onBlur={close} onKeyDown={useKeyboard}
          role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? listId : undefined} aria-activedescendant={activeOption} />
      </label>
      {expanded && <ul className="checkout-address-suggestions" id={listId} role="listbox" aria-label="Подсказки адреса доставки">
        {suggestions.map((address, index) => (
          <li key={address} id={`${listId}-${index}`} role="option" aria-selected={index === active}
            onPointerDown={event => event.preventDefault()} onClick={() => choose(address)}>{address}</li>
        ))}
      </ul>}
      {query && result?.query === query && result.failed && (
        <p className="checkout-phone-status checkout-address-status" role="status">Не удалось загрузить подсказки. Введите адрес вручную.</p>
      )}
    </div>
  )
}
