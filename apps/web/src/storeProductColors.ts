// The original eight palettes come from docs/02-design/demo.js.
const detailPalettes = new Map([
  ["молочный", { tone: "#523b30", stage: "#f0e9dc", swatch: "#e5d9c2" }],
  ["розовый", { tone: "#5e3d42", stage: "#efddda", swatch: "#d0a5a0" }],
  ["синий", { tone: "#2b414b", stage: "#dce6e8", swatch: "#dce6e8" }],
  ["белый", { tone: "#343e35", stage: "#e6e9df", swatch: "#e6e9df" }],
  ["бежевый", { tone: "#4b4134", stage: "#e9e0d1", swatch: "#b8a385" }],
  ["пыльная роза", { tone: "#633a43", stage: "#f1dcdd", swatch: "#a66c68" }],
  ["шалфейный", { tone: "#354539", stage: "#e3eadd", swatch: "#748058" }],
  ["серо-синий", { tone: "#283e4c", stage: "#dce7ee", swatch: "#506475" }],
  ["голубой", { tone: "#31556c", stage: "#dfedf5", swatch: "#a7c7da" }],
  ["бирюзовый", { tone: "#225454", stage: "#d8eeea", swatch: "#6cacaa" }],
  ["зелёный", { tone: "#354d37", stage: "#e1ebdd", swatch: "#789575" }],
  ["оливковый", { tone: "#484c30", stage: "#e9e9d8", swatch: "#929364" }],
  ["жёлтый", { tone: "#665425", stage: "#f6ebc9", swatch: "#dfc16a" }],
  ["персиковый", { tone: "#734b39", stage: "#f3e0d4", swatch: "#e7b599" }],
  ["терракотовый", { tone: "#673e30", stage: "#f0d8c9", swatch: "#b4765d" }],
  ["красный", { tone: "#6e393b", stage: "#f0d9d9", swatch: "#b76c6e" }],
  ["бордовый", { tone: "#563345", stage: "#ecdce4", swatch: "#8e5c72" }],
  ["лавандовый", { tone: "#514366", stage: "#e9e2f2", swatch: "#ad9bc1" }],
  ["коричневый", { tone: "#513c32", stage: "#eaded5", swatch: "#9b7762" }],
  ["серый", { tone: "#40474a", stage: "#e7e9e9", swatch: "#929a9d" }],
  ["чёрный", { tone: "#2b3030", stage: "#e3e5e4", swatch: "#353b3b" }],
])

export const productColors = Array.from(detailPalettes.keys(), color => color[0].toLocaleUpperCase("ru") + color.slice(1))

function normalizeColor(color: string) {
  return color.toLocaleLowerCase("ru").trim().replaceAll("ё", "е")
}

const palettesByColor = new Map(Array.from(detailPalettes, ([color, palette]) => [normalizeColor(color), palette]))

export function productPalette(color: string) {
  return palettesByColor.get(normalizeColor(color))
}
