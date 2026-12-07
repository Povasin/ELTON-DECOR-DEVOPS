import type { Customer } from "./customerAuthApi"

export function getCustomerContactPhone(customer: Customer | null) {
  if (!customer) return null
  return customer.contact_phone === undefined ? customer.phone : customer.contact_phone
}

export function displayCustomerPhone(phone: string) {
  return phone.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, "+7 ($1) $2-$3-$4")
}

export function normalizeCustomerPhone(phone: string) {
  if (!/^\+?[\d\s()-]+$/.test(phone) || (phone.startsWith("+") && !/^\+7/.test(phone))) return ""
  const digits = phone.replace(/\D/g, "")
  if (phone.startsWith("+") && digits.length !== 11) return ""
  const national = digits.length === 11 && /^[78]/.test(digits) ? digits.slice(1) : digits
  return /^9\d{9}$/.test(national) ? `+7${national}` : ""
}
