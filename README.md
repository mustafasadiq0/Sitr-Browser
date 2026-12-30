# Sitr for Browser · ستر للمتصفح

[العربية](README.ar.md)

An experimental Chrome and Edge extension that finds sensitive data in what you type, paste or upload, and masks it inside the browser before it reaches ChatGPT, Claude or Gemini. It understands Arabic, Iraqi dialect, Arabizi and English. The interface is in Arabic.

![The alert shown before a message with sensitive data is sent](docs/alert.png)

## What it does

- **Stops** a message, paste or file that contains sensitive data, and shows what it found.
- **Masks** names, phone numbers, emails, passwords, bank details, addresses, network details, contract numbers and more, with tokens such as `[هاتف_1]`. The same value keeps the same token in that tab.
- **Restores** the original values in its own panel only. It never writes them into the page.
- **Blocks** text stamped "Top secret" / «سري للغاية», and any phrase your organization bans.
- **Checks files**: text, Word, Excel and PowerPoint. It asks you to confirm images and PDFs, because it cannot read them.
- It never presses Send for you.

## Privacy

- It makes no network requests. Its only browser permission is `storage`, and it runs only on the ChatGPT, Claude and Gemini sites.
- Tokens stay in memory and disappear when the tab closes. Passwords are never stored, so they cannot be restored.
- Statistics are daily counts, with no text.

## Install

1. Download `sitr-browser-0.2.0.zip` from Releases and unzip it into a folder you will keep.
2. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the `sitr-browser` folder, the one with `manifest.json` in it.
4. Reload ChatGPT, Claude or Gemini. A badge reading «ستر يعمل» appears at the bottom left.

## Try it with made-up data only

| Type or paste | Expected |
|---|---|
| اشرح لي الفرق بين الراوتر والسويج | Sent normally |
| راسل السيد علي حسن الساعدي على 07701234567 | Alert, then masking |
| password: Test12!abc | Alert, with no "send as is" option |
| A line «سري للغاية» with any text under it | Blocked |
| Ask the tool for a message using [شخص_1], then press the badge | The answer with the original name |

If the badge is missing, or the second line is sent without an alert, that site has changed its page. Stop using the extension there and open an issue.

## Accuracy

Measured on 460 prompts from the Scorpion benchmark, labeled by its two authors ("confidential" and above against everything below). They are synthetic texts about a fictional oil company and were not used to train the classifier.

| Method | Recall | Precision | F1 |
|---|---|---|---|
| Rules only | 39% | 76% | 0.52 |
| Final decision (rules + Scorpion classifier) | 94% | 81% | 0.87 |

- It wrongly alerted on 42 of 274 non-confidential prompts (15%), and on 2 of 40 everyday questions we wrote.
- The classifier threshold (0.8) was chosen after looking at this same sample, so these figures are somewhat optimistic.
- 103 checks pass in Chromium on stand-in pages built with ProseMirror, Quill and a plain text box. **It has not been tested on the real sites.**

## Limits

- It lowers the chance of an accidental leak. It does not stop someone who wants to get around it, and it does not replace an organization's DLP or policy.
- It does not cover phone or desktop apps, other browsers or other sites.
- Some sites may save a draft while you type, before you press Send. Pasted text is stopped first; typed text is not.
- An Arabic password written after «هي» or «هو» without a colon is not stopped.
- Masking values does not hide the idea of a confidential text.

## Central deployment

Publish it in the Chrome or Edge store (it can be unlisted), then require it with the `ExtensionInstallForcelist` policy. `managed_schema.json` lists the settings, including `locked` to prevent turning it off, and `maskTerms` and `blockTerms` for your organization's phrases.

## Tests

```sh
node test/run.js        # masking and tokens
node test/v12.js        # the Sitr 1.2 cases
node test/redos.js      # nothing may freeze the page
node test/benchmark.js path/to/scorpion/benchmark/v1

# in a real browser, on stand-in pages
pip install playwright python-docx && playwright install chromium
(cd test/pages && npm install && npm run build)
python test/browser.py
```

## Credits and license

Apache License 2.0, see `LICENSE` and `NOTICE`. The classifier and classification rules come from [Scorpion](https://github.com/nawaralseelawi/scorpion) by Nawar S. Alseelawi and Mustafa S. Aljumaily ([arXiv:2612.23242](https://arxiv.org/abs/2612.23242)). The masking engine comes from [Sitr](https://github.com/mustafasadiq0/Sitr) by Mustafa S. Aljumaily.

Not affiliated with OpenAI, Anthropic or Google.
