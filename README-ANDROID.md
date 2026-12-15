# Manaus Drive na Google Play

O jogo é empacotado com Capacitor (WebView nativo com os arquivos do jogo dentro do app, sem depender da internet).

## Requisitos no Mac
Node 24+, Android Studio (traz o JDK e o SDK) e uma conta no Google Play Console.

## Rodar no celular (teste)
1. `npm install`
2. Ligue o celular por USB com depuração USB ativa
3. `npm run android:open` e clique em Run no Android Studio

## Gerar o pacote da loja (.aab)
1. Crie a chave de assinatura (uma vez só, GUARDE O ARQUIVO E A SENHA, sem eles não há como atualizar o app):
   `keytool -genkey -v -keystore android/manausdrive.jks -alias manausdrive -keyalg RSA -keysize 2048 -validity 10000`
2. Crie `android/keystore.properties`:
   ```
   storeFile=manausdrive.jks
   storePassword=SUA_SENHA
   keyAlias=manausdrive
   keyPassword=SUA_SENHA
   ```
3. `npm run android:aab`
4. O arquivo sai em `android/app/build/outputs/bundle/release/app-release.aab`

Ao enviar, ative a Assinatura de apps do Google Play (padrão) e guarde a keystore como chave de upload.

## Nova versão
Aumente `versionCode` (e `versionName`) em `android/app/build.gradle` e rode `npm run android:aab` de novo.

## ID do app
`br.com.manausdrive.game` (em `capacitor.config.json` e `android/app/build.gradle`). Depois do primeiro envio ele não pode mais ser trocado.

## Loja (compras no app)
O código está em `src/store.js` (catálogo e ligação com o Google Play Billing). Os produtos precisam ser criados no Play Console com os mesmos IDs; veja `store/ficha-play-store.md`. Fora do app Android a loja aparece com os botões desligados.
As compras valem só no aparelho (progresso salvo localmente, sem servidor). Se o jogo crescer, vale validar as compras num servidor.
