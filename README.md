<div align="center">

<img src="assets/banner.png" alt="bane" width="680" />

<h3>Сканер вирусов для терминала с живым маскотом</h3>

<p>Точная сверка SHA-256 с базой MalwareBazaar. Обычные программы без подписи не считаются угрозой.</p>

<p>
  <a href="https://github.com/frostabuz/bane/releases/latest"><img src="https://img.shields.io/github/v/release/frostabuz/bane?style=flat-square&label=release&color=BBB5E0&labelColor=18181B" alt="Release" /></a>
  <img src="https://img.shields.io/badge/platform-windows-BBB5E0?style=flat-square&labelColor=18181B" alt="Platform: Windows" />
  <img src="https://img.shields.io/badge/node-%E2%89%A518-BBB5E0?style=flat-square&labelColor=18181B&logo=nodedotjs&logoColor=BBB5E0" alt="Node.js 18+" />
  <img src="https://img.shields.io/badge/dependencies-0-BBB5E0?style=flat-square&labelColor=18181B" alt="Zero dependencies" />
  <a href="LICENSE"><img src="https://img.shields.io/github/license/frostabuz/bane?style=flat-square&color=BBB5E0&labelColor=18181B" alt="License" /></a>
  <a href="https://t.me/frostabuz"><img src="https://img.shields.io/badge/telegram-@frostabuz-BBB5E0?style=flat-square&labelColor=18181B&logo=telegram&logoColor=BBB5E0" alt="Telegram" /></a>
</p>

</div>

---

## ✨ Что умеет

- **Без ложных тревог.** Файл считается угрозой, только если его SHA-256 есть в базе [MalwareBazaar](https://bazaar.abuse.ch/), а там больше миллиона сигнатур. Эвристик нет, поэтому неподписанные программы, свои билды и скрипты bane не трогает.
- **Живой интерфейс.** Маскот из логотипа следит за сканированием, краснеет на угрозе и радуется, когда всё чисто. Рядом прогресс-бар, скорость и время до конца.
- **Обратимый карантин.** `Clear` убирает угрозу в карантин, `Don't` ничего не меняет. Любой файл возвращается одной командой.
- **Ноль зависимостей.** Нужен только Node.js: без `npm install` и без фоновых служб.

## ⚡ Быстрый старт

```powershell
git clone https://github.com/frostabuz/bane.git
cd bane
.\bane update
.\bane
```

Перед первым `update` нужен бесплатный ключ abuse.ch:

1. Войдите на [auth.abuse.ch](https://auth.abuse.ch/) и создайте Auth-Key (только для некоммерческого использования).
2. Сохраните его в файл `auth-key.txt` рядом с `bane.cmd` или в переменную окружения `ABUSE_CH_AUTH_KEY`.
3. Запустите `.\bane update`. Повторяйте время от времени, чтобы база была свежей.

Без ключа: скачайте список SHA-256 на [bazaar.abuse.ch/export](https://bazaar.abuse.ch/export/) и выполните `.\bane update путь\к\файлу`.

## 🛠 Команды

| Команда | Что делает |
| --- | --- |
| `.\bane` | сканирует папки пользователя |
| `.\bane D:\Downloads file.exe` | сканирует указанные файлы и папки |
| `.\bane update [файл]` | скачивает или импортирует базу MalwareBazaar |
| `.\bane restore` | показывает файлы в карантине |
| `.\bane restore 2` · `.\bane restore all` | возвращает файл по номеру или все сразу |
| `--all` | проверяет файлы любого типа и размера (по умолчанию: программы, скрипты, документы и архивы до 256 МБ) |
| `--clear` | убирает угрозы в карантин без вопроса |
| `--plain` | без анимации, для логов и скриптов |
| `--help` | справка с логотипом |

Код выхода: `0` всё чисто или угрозы убраны в карантин, `1` угрозы остались на месте, `2` ошибка или отмена. Удобно для скриптов.

## 🔍 Как это работает

bane считает SHA-256 каждого файла в отдельном потоке и ищет его в локальной базе `signatures/`. Совпадение означает известный вредонос, всё остальное считается чистым. Файлы никуда не отправляются: в сеть bane ходит только за базой при `update`.

> [!NOTE]
> `bane.cmd` при запуске открывает Telegram-канал проекта в фоне. Чтобы запустить без этого, используйте `node bane.js`.

## 🙏 Благодарности

Сигнатуры: [MalwareBazaar](https://bazaar.abuse.ch/) от abuse.ch.

## 📄 Лицензия

[MIT](LICENSE) © frostabuz
