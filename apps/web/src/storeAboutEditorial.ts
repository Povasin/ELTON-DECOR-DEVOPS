import type { BuyerAnswerPart } from "./buyerSelectionQuestions"

type EditorialNote = { heading: string; body: readonly BuyerAnswerPart[] }

export const storeDecorGuide: EditorialNote = {
  heading: "Как выбрать декор",
  body: [
    "Что измерить перед покупкой вазы, букета для полки или картины над диваном. ",
    { href: "/buyers/faq", label: "Разобрать на примерах" },
    ".",
  ],
}

export const storeEditorialNotes: readonly EditorialNote[] = [
  {
    heading: "ELTON & DECOR",
    body: [
      "Керамические вазы, искусственные цветы, готовые композиции и картины для дома. В каталоге можно подобрать отдельный букет к своей вазе или выбрать композицию, в которой горшок уже входит в комплект.",
    ],
  },
  {
    heading: "Куда поставить",
    body: [
      "На узкой консоли сравните глубину столешницы с размером основания вазы. Для обеденного стола подойдёт низкая композиция, которая оставит открытым обзор между сидящими.",
    ],
  },
  {
    heading: "Где купить",
    body: [
      "Наш декор также представлен на витринах Ozon и Wildberries. ",
      { href: "/buyers/contacts", label: "Контакты и реквизиты продавца" },
      ".",
    ],
  },
]
