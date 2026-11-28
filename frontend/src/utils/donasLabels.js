// Display labels only. Never use these translations as saved codes or API values.
const labels={
  cash:'Наличные',card:'Карта',delivery:'Доставка',online:'Онлайн',
  opex:'Текущие расходы',capex:'Капитальные расходы',OPEX:'Текущие расходы',CAPEX:'Капитальные расходы',UZS:'сум',
  Rent:'Аренда',Fuel:'Топливо','Gas/Electricity':'Газ и электричество',Staff:'Персонал',Internet:'Интернет',Cleaning:'Уборка',Repairs:'Ремонт',Other:'Прочее',
  Equipment:'Оборудование','Truck/Vehicle':'Транспорт',Renovation:'Переоборудование',Tools:'Инструменты',Furniture:'Мебель',Electronics:'Электроника','Branding/Signage':'Оформление и вывески','License/Legal':'Лицензии и юридические расходы',
  g:'г',kg:'кг',ml:'мл',l:'л',pcs:'шт.',
  active:'Активно',inactive:'Неактивно',archived:'В архиве',draft:'Черновик',rd:'В разработке',approved:'Утверждено',
  lock:'Месяц закрыт',unlock:'Месяц открыт для правок',update:'Правка',resnapshot:'Пересчёт итогов',sync:'Обновление итогов',create:'Создание',delete:'Удаление',
  purchase:'Закупка',consume:'Использование',waste:'Порча',correction:'Корректировка',other:'Другое',
  revenue:'Выручка',cogs:'Себестоимость',opex_total:'Текущие расходы',capex_total:'Капитальные расходы',loan_paid:'Выплата по кредиту',notes:'Примечание',cash_end:'Остаток денег',cash_start:'Начальный остаток',owner_capital:'Собственные вложения',bank_loan:'Полученный кредит',reserve_target_months:'Целевой запас денег',currency:'Валюта',
  Unauthorized:'Нужно войти в кабинет',Forbidden:'Недостаточно прав','Failed to fetch':'Не удалось связаться с сервером',
};
export function donasLabel(value){const key=String(value??'');return Object.hasOwn(labels,key)?labels[key]:key;}
