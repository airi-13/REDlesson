https://airi-13.github.io/REDlesson/

## Google Apps Script の自動反映

- `gas/**` を `main` に push すると、GitHub Actions の `Deploy Google Apps Script` が自動実行されます。
- 処理内容は clasp による Apps Script ソースの push と、既存ウェブアプリデプロイの更新です。公開 URL は既存のデプロイ ID を使うため変わりません。
- 初回のみ、GitHub リポジトリの Settings > Secrets and variables > Actions に以下の3つを登録してください。
  - `CLASP_CREDENTIALS`: Apps Script にアクセスできる Google アカウントで認証した `~/.clasprc.json` のファイル内容全体
  - `GAS_SCRIPT_ID`: 対象 Apps Script プロジェクトのスクリプト ID
  - `GAS_DEPLOYMENT_ID`: 更新対象ウェブアプリのデプロイ ID（URL の `/s/...` と `/exec` の間の文字列）
- 認証情報は GitHub Secrets にのみ保存し、チャット・ソースコード・通常の GitHub ファイルには貼り付けないでください。
- Secrets 登録後は Actions > Deploy Google Apps Script > Run workflow から手動実行できます。以後は `gas/**` の変更で自動実行されます。
- GitHub Actions の実行結果が成功になったことを確認してから、公開ページで動作確認してください。

## フォーム送信・メール設定

- 各フォームは共通関数 `RED.submitApplication()` を使い、GASの受付結果を受付IDで照会します。画面はGAS側の処理結果が確認できてから完了表示へ進みます。
- 管理側の受信先・返信先は `tennodai.red+form@gmail.com` に統一しています。Gmailのプラスアドレスは受信先として使えますが、送信元として表示するには、Gmailの「他のメールアドレスを追加（メールの送信元）」でエイリアス設定が必要です。設定済みの場合、GASはその送信元を利用します。未設定の場合は実行アカウントのアドレスから送信し、返信先をフォーム用アドレスにします。
