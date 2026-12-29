//! Cross-process serialization for workspace cache snapshots.
//!
//! A sibling `.lock` file holds an OS advisory lock for the duration of one write.
//! The target itself is replaced atomically, so locking the target inode would not
//! serialize concurrent writers; the lock file stays in place and is never deleted.

use std::fs::{File, OpenOptions};
use std::path::Path;

use crate::{SearchError, SearchResult};

pub(crate) fn lock_target(path: &Path) -> SearchResult<File> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| SearchError::VectorIndexIo(error.to_string()))?;
    }
    let lock_path = path.with_extension("lock");
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&lock_path)
        .map_err(|error| SearchError::VectorIndexIo(error.to_string()))?;
    file.try_lock().map_err(|_| {
        SearchError::VectorIndexIo(
            "另一个进程正在写入同一检索缓存，请稍后重试".to_string(),
        )
    })?;
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lock_target_rejects_a_second_writer_until_release() {
        let dir = std::env::temp_dir().join(format!(
            "neuink-search-cache-lock-{}",
            std::process::id()
        ));
        let target = dir.join("cache.bin");
        let first = lock_target(&target).expect("first lock");
        let second = lock_target(&target);
        assert!(second.is_err(), "second writer must be rejected");
        drop(first);
        assert!(lock_target(&target).is_ok());
        let _ = std::fs::remove_dir_all(dir);
    }
}
