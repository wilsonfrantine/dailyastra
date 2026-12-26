use std::path::Path;

pub const TASK_NAME: &str = "DailyAstraDailySync";

pub fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

/// Gera XML v1.2 para o Agendador de Tarefas do Windows (least privilege, sem boot blocking).
/// Usa `<StartWhenAvailable>true</StartWhenAvailable>` + `<RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>`
/// para garantir execução diária leve e retomada caso o PC esteja desligado às 09:00.
pub fn build_task_xml(exe_path: &Path) -> String {
    let exe_escaped = escape_xml(&exe_path.to_string_lossy());
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>DailyAstra — Atualização diária silenciosa do papel de parede NASA APOD.</Description>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>2026-01-01T09:00:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay>
        <DaysInterval>1</DaysInterval>
      </ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <ExecutionTimeLimit>PT5M</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{exe_escaped}</Command>
      <Arguments>--sync-daily</Arguments>
    </Exec>
  </Actions>
</Task>"#
    )
}

#[cfg(windows)]
pub fn sync_scheduled_task(data_dir: &Path, enabled: bool) -> Result<(), String> {
    use std::fs;
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    use crate::paths::temp_task_xml_path;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if !enabled {
        let output = Command::new("schtasks")
            .args(["/Delete", "/TN", TASK_NAME, "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        match output {
            Ok(out) if out.status.success() => return Ok(()),
            Ok(out) => {
                let stderr = String::from_utf8_lossy(&out.stderr).to_ascii_lowercase();
                let stdout = String::from_utf8_lossy(&out.stdout).to_ascii_lowercase();
                // Tarefa inexistente já atende ao estado desejado.
                if stderr.contains("cannot find")
                    || stderr.contains("não pôde encontrar")
                    || stderr.contains("não conseguiu encontrar")
                    || stdout.contains("cannot find")
                    || out.status.code() == Some(1)
                {
                    return Ok(());
                }
                return Err(format!(
                    "Falha ao remover tarefa agendada: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ));
            }
            Err(e) => return Err(format!("Falha ao executar schtasks: {e}")),
        }
    }

    let exe_path =
        std::env::current_exe().map_err(|e| format!("Falha ao localizar executável atual: {e}"))?;
    let xml = build_task_xml(&exe_path);

    let mut utf16_bytes = Vec::with_capacity(2 + xml.len() * 2);
    utf16_bytes.extend_from_slice(&[0xFF, 0xFE]); // UTF-16LE BOM
    for unit in xml.encode_utf16() {
        utf16_bytes.extend_from_slice(&unit.to_le_bytes());
    }

    let xml_path = temp_task_xml_path(data_dir);
    let _ = fs::create_dir_all(data_dir);
    let xml_write = fs::write(&xml_path, &utf16_bytes);

    let xml_ok = if xml_write.is_ok() {
        let out = Command::new("schtasks")
            .args([
                "/Create",
                "/TN",
                TASK_NAME,
                "/XML",
                &xml_path.to_string_lossy(),
                "/F",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let _ = fs::remove_file(&xml_path);
        matches!(out, Ok(ref o) if o.status.success())
    } else {
        false
    };

    if xml_ok {
        return Ok(());
    }

    // Fallback simples se /XML falhar em algum ambiente restrito.
    let task_run = format!("\"{}\" --sync-daily", exe_path.to_string_lossy());
    let output = Command::new("schtasks")
        .args([
            "/Create",
            "/TN",
            TASK_NAME,
            "/SC",
            "DAILY",
            "/ST",
            "09:00",
            "/TR",
            &task_run,
            "/F",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Falha ao executar schtasks: {e}"))?;

    if output.status.success() {
        Ok(())
    } else {
        Err(format!(
            "Falha ao criar tarefa agendada: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ))
    }
}

#[cfg(not(windows))]
pub fn sync_scheduled_task(_data_dir: &Path, _enabled: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_valid_escaped_task_xml() {
        let xml = build_task_xml(Path::new(r"C:\Users\A&B\DailyAstra\DailyAstra.exe"));
        assert!(xml.contains("<?xml version=\"1.0\" encoding=\"UTF-16\"?>"));
        assert!(xml.contains("<StartWhenAvailable>true</StartWhenAvailable>"));
        assert!(xml.contains("<RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>"));
        assert!(xml.contains("<RunLevel>LeastPrivilege</RunLevel>"));
        assert!(xml.contains("<Arguments>--sync-daily</Arguments>"));
        assert!(xml.contains(r"C:\Users\A&amp;B\DailyAstra\DailyAstra.exe"));
    }
}
