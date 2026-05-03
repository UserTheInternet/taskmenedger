$ErrorActionPreference = "Stop"

Write-Host "[1/4] Создание venv и установка зависимостей"
python -m venv .venv
. .\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install pywebview==5.1 pyinstaller

Write-Host "[2/4] Проверка веб-бандла"
python scripts\verify_web_bundle.py

Write-Host "[3/4] Сборка launcher.exe"
pyinstaller --noconfirm --onefile --windowed --name Taskmenedger app/launcher.py

Write-Host "[4/4] Сборка установщика Inno Setup"
# Требуется установленный Inno Setup 6 и доступный iscc.exe в PATH
iscc installer\Taskmenedger.iss

Write-Host "Готово: dist\Taskmenedger.exe и installer\Output\Taskmenedger-Setup.exe"
