# Clinical Workspace

A Node.js prototype for AI-assisted clinical documentation.

It converts doctor dictation into:
- transcript-backed clinical notes
- NLP categories
- ICD-10 / CPT / RxNorm mappings
- patient EHR updates
- draft insurance claim records

## Project Path

```powershell
C:\Users\gunas\OneDrive\Documents\New project
```

## How To Run

Open PowerShell and run:

```powershell
cd "C:\Users\gunas\OneDrive\Documents\New project"
node server.js
```

If you want to use npm:

```powershell
cd "C:\Users\gunas\OneDrive\Documents\New project"
& "C:\Program Files\nodejs\npm.cmd" start
```

You can also double-click:

```text
start-app.cmd
```

## Links

Home page:

```text
http://localhost:3000
```

Clinical workspace:

```text
http://localhost:3000/index.html
```

Backend health check:

```text
http://localhost:3000/api/health
```

## Demo Flow

1. Open `http://localhost:3000`
2. Click `Open Clinical Workspace`
3. Click `Load demo encounter`
4. Click `Generate note + codes`
5. The backend stores encounter, EHR, patient, and insurance claim data

## Stored Data Files

- `data/encounters.json`
- `data/patients.json`
- `data/ehr.json`
- `data/insurance_claims.json`

## Main Files

- `home.html` - separate minimal home page
- `index.html` - doctor workspace UI
- `app.js` - frontend logic
- `server.js` - Node.js backend and storage
- `styles.css` - styling
- `start-app.cmd` - Windows launcher

## What The Prototype Does

- accepts doctor speech or typed notes
- extracts symptoms, medicines, tests, and treatment categories
- generates structured documentation
- maps diagnosis and treatment to billing-related codes
- links the result to patient, hospital, EHR, and insurance records

## GitHub Push

Remote configured for:

```text
https://github.com/gunaseelanvinoth/clinical-workspace.git
```

After creating the repo on GitHub, push with:

```powershell
cd "C:\Users\gunas\OneDrive\Documents\New project"
git push -u origin main
```
