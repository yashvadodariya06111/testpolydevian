# Polymarket · Cosmos of Events

Интерактивная 3D-визуализация событий с [polymarket.com](https://polymarket.com) в виде галактик в космосе.
Каждое событие — светящаяся планета, сгруппированная по категории (Politics, Crypto, Sports, Esports, …).
Размер — по объёму торгов, свечение — Unreal Bloom, фон — нейбулы и звёздные поля.

## Что внутри

```
polymarket-3d/
├── index.html          — точка входа
├── css/style.css       — HUD-стили (панели, тултипы, легенда, детали)
├── js/main.js          — Three.js сцена, raycasting, постобработка
├── data/events.json    — снимок активных рынков (500 шт., топ по объёму)
├── fetch_events.py     — обновить снимок из Polymarket Gamma API
└── README.md
```

## Запуск

Файл `index.html` использует ES modules и загружает Three.js с `unpkg.com`.
Открытие напрямую через `file://` может блокировать `fetch('data/events.json')`
в некоторых браузерах — надёжнее запустить простой HTTP-сервер:

```bash
cd ~/Desktop/polymarket-3d
python3 -m http.server 8765
# затем в браузере: http://localhost:8765/
```

## Обновление данных

```bash
cd ~/Desktop/polymarket-3d
python3 fetch_events.py
```

Скрипт тянет 500 активных событий из `https://gamma-api.polymarket.com/events`,
отсортированных по объёму, упрощает структуру и пишет в `data/events.json`.

## Управление

- **Мышь / тачпад** — орбитальное вращение
- **Колёсико** — варп (зум)
- **Наведение** — подсветка + тултип (объём, 24ч, вероятность, дата)
- **Клик по планете** — детали справа + ссылка на polymarket
- **Легенда слева** — включение/выключение «галактик» по категориям
- **Поиск сверху** — фильтр по названию или тегу
- **◴** — переключить авто-вращение, **⟲** — сбросить камеру

## Технологии

- Three.js 0.161 (WebGL2) + OrbitControls
- Постобработка: RenderPass + UnrealBloomPass + OutputPass
- Собственные шейдеры для звёзд (мерцание), canvas-текстуры для свечения
- Без сборки: import-maps + чистый ES-модуль
