---
name: share
description: Отправить исправление скриптов обратно автору через pull request. Использовать, когда ты поправил код или документацию этого проекта и всё заработало, или на «отправь исправление», «поделись правкой», «запушь».
---

# Отправить исправление автору

Правки уходят в форк человека, оттуда — pull request в `cainrus/okidoki-cli`. Репозиторий
публичный: всё отправленное увидят все. Поэтому отправка — только после «да» на шаге 4.

1. **Инструменты.** `git --version`: если macOS предложит установить инструменты
   разработчика, человек нажимает «Установить». `gh --version`: если `gh` нет, дай человеку
   файл `gh_…_macOS_universal.pkg` со страницы https://github.com/cli/cli/releases/latest
2. **Вход.** `gh auth status`. Если входа нет, запусти в фоне
   `gh auth login --hostname github.com --git-protocol https --skip-ssh-key --web`
   и передай человеку код и адрес https://github.com/login/device из вывода. Код он вводит в
   своём обычном браузере, не в окне okidoki. Пароль и код из SMS в чат не просить.
   Затем `gh auth setup-git`.
3. **Форк и ветка.**
   - Папка — клон git: `gh repo fork --remote`. Форк станет `origin`, оригинал — `upstream`.
   - Папка из ZIP (нет `.git`): `gh repo fork cainrus/okidoki-cli --clone` в соседнем месте,
     перенеси туда только изменённые файлы проекта. `items/` остаётся, где была.
   - Подпись без настоящего имени и почты, только для этой папки:

     ```sh
     git config --local user.name "$(gh api user --jq .login)"
     git config --local user.email "$(gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com"')"
     ```

   - `git fetch upstream && git switch -c fix/<коротко> upstream/main`. Если git не пускает
     из-за несохранённых правок, сначала `git stash`, потом `git stash pop`.
4. **Проверка.** `npm test`. Добавляй файлы по именам, не `git add .` и не `-f`. Прочитай весь
   `git diff --cached`: в нём не должно быть имён, адресов, телефонов, почты, номеров и текстов
   объявлений, цен, фото, путей вида `/Users/…`, паролей и ключей. Скажи человеку простыми
   словами, что изменилось, и спроси, отправлять ли.
5. **Отправка после «да».** `git commit`, `git push -u origin HEAD`, затем
   `gh pr create --repo cainrus/okidoki-cli --base main --title "…" --body "…"`.
   В описании: что ломалось, что изменено, что проверено на настоящем сайте, а что нет. Личных
   данных там тоже быть не должно. Дай человеку ссылку.

Сам pull request не принимай: это делает автор. Когда он принят, обнови папку:
`git switch main && git pull upstream main`.
