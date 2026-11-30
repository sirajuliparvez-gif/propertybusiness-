"use client"

import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"
import { toLatinNumber } from "@/lib/latin-digits"

// A browser number box silently drops Bengali digits: typing ৫০০ left it empty. Number
// fields are therefore plain text boxes with a number keyboard that turn ৫০০ into 500 as
// you type, keep only digits and one point, and still enforce min / max.
function useNumberField(
  props: React.ComponentProps<"input">,
  ref: React.ForwardedRef<HTMLInputElement> | undefined,
) {
  const inner = React.useRef<HTMLInputElement | null>(null)
  const { min, max, step, onChange } = props
  const isNumberType = props.type === "number"

  const checkRange = React.useCallback((input: HTMLInputElement) => {
    const value = input.value.trim()
    const number = Number(value)
    const bn = document.documentElement.lang === "bn"
    let message = ""
    if (value !== "" && Number.isFinite(number)) {
      if (min != null && min !== "" && number < Number(min)) message = bn ? `${min} বা তার বেশি লিখুন` : `Enter ${min} or more`
      else if (max != null && max !== "" && number > Number(max)) message = bn ? `${max}-এর বেশি লেখা যাবে না` : `Enter ${max} or less`
      else if (step !== "any" && (step == null || step === "" || Number(step) > 0)) {
        // Same rule the number box had: whole steps from min, and no step given means 1.
        const stepSize = step == null || step === "" ? 1 : Number(step)
        const base = min != null && min !== "" ? Number(min) : 0
        const steps = (number - base) / stepSize
        if (Math.abs(steps - Math.round(steps)) > 1e-3) {
          message = stepSize === 1 ? (bn ? "দশমিক ছাড়া পূর্ণ সংখ্যা লিখুন" : "Enter a whole number") : (bn ? `${step} করে লিখুন` : `Use steps of ${step}`)
        }
      }
    } else if (value !== "" && !Number.isFinite(number)) {
      message = bn ? "শুধু সংখ্যা লিখুন" : "Enter a number"
    }
    input.setCustomValidity(message)
  }, [min, max, step])

  React.useEffect(() => {
    if (isNumberType && inner.current) checkRange(inner.current)
  })

  React.useImperativeHandle(ref, () => inner.current as HTMLInputElement, [])

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const cleaned = toLatinNumber(input.value)
    if (cleaned !== input.value) {
      const caret = input.selectionStart ?? cleaned.length
      const removedBeforeCaret = input.value.length - cleaned.length
      input.value = cleaned
      const position = Math.max(0, caret - removedBeforeCaret)
      input.setSelectionRange(position, position)
    }
    checkRange(input)
    onChange?.(event)
  }

  return { inner, handleChange }
}

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  function Input({ className, type, ...props }, ref) {
    const isNumber = type === "number"
    const { inner, handleChange } = useNumberField({ ...props, type }, ref)
    const numberProps = isNumber
      ? {
          type: "text",
          inputMode: "decimal" as const,
          autoComplete: props.autoComplete ?? "off",
          onChange: handleChange,
        }
      : { type }
    return (
      <InputPrimitive
        data-slot="input"
        className={cn(
          "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
          className
        )}
        {...props}
        {...numberProps}
        ref={inner}
      />
    )
  }
)

export { Input }
