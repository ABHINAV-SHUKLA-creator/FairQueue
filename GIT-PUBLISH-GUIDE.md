# Publish FairQueue to GitHub

This guide assumes you have extracted the complete FairQueue folder and want to publish **all project files** to a GitHub repository.

## Before publishing

1. Install Git for Windows and sign in to GitHub from your preferred Git credential manager.
2. Create an **empty** GitHub repository (do not initialize it with a README, license, or `.gitignore` if you plan to use the commands below).
3. Keep real credentials in local `.env` files only. The repository ignores `.env` files; commit only the provided `.env.example` templates.
4. Do not commit `node_modules`, local database data, access tokens, passwords, private keys, or payment credentials.

## PowerShell: stage and push the entire project

Open PowerShell in the extracted `FairQueue` folder. Replace the example repository URL with your own GitHub repository URL.

```powershell
# Confirm you are in the project root
Get-Location

# Check Git is installed
git --version

# Initialize Git (skip this if the folder is already a Git repository)
if (-not (Test-Path .git)) { git init }

# Use the standard primary branch name
git branch -M main

# Stage every non-ignored project file
git add -A

# Inspect exactly what will be committed
git status --short

# Review staged file names and check for secrets before continuing
git diff --cached --name-only
git diff --cached

# Commit the complete project
git commit -m "Build FairQueue distributed booking fairness platform"

# Add your GitHub repository (run only once for a new local repository)
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git

# Verify the remote before pushing
git remote -v

# Push the main branch
git push -u origin main
```

If `origin` already exists, update it instead of adding it again:

```powershell
git remote set-url origin https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git
git push -u origin main
```

If Git reports that the remote contains commits you do not have locally, stop and inspect the repository history before integrating it. Do not force-push just to bypass the warning.

## Prompt for a coding agent in VS Code

Paste the following into your coding agent after opening the extracted `FairQueue` project folder. Replace the repository URL placeholder first.

> Review the entire FairQueue repository. Do not rewrite or delete working files unnecessarily. Check the `.gitignore`, ensure real secrets and local data are excluded, run the project's automated tests (`npm test` from `server`), and inspect the Git diff for accidental credentials or generated files. Then initialize Git if needed, set the branch to `main`, stage all intended project files with `git add -A`, and show me `git status` plus the staged file list. Create a commit with message `Build FairQueue distributed booking fairness platform`. Set `origin` to `https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git` (or update it if it already exists), verify the remote, and push `main`. Do not force-push, do not publish `.env` files or secrets, and stop to ask me if there is any unexpected remote history, authentication issue, secret, or destructive action. Report the exact test result, commit hash, remote branch, and push result. Do not claim the push succeeded unless the Git command confirms it.

## What gets published

- `client/`: browser interface
- `server/`: local and distributed Node.js services, adapters, workers, and tests
- `ops/`: Docker Compose, Nginx, MongoDB initialization, and environment template
- `docs/`: architecture, security, operations, test reports, acceptance plan, and demo script
- Root project instructions and launch script

The `.gitignore` excludes `.env`, `node_modules`, local JSON data, and OS metadata. Review `git status` before committing regardless.
