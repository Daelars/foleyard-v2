#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "sqlite3.h"

#define ROW_COUNT 100000
#define BATCH_SIZE 500
#define BASE_TIMESTAMP 1700000000000LL

static double sorted_value(double *values, int count, int index) {
  double copy[5];
  memcpy(copy, values, sizeof(double) * count);
  for (int i = 0; i < count; i++) {
    for (int j = i + 1; j < count; j++) {
      if (copy[j] < copy[i]) {
        double tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp;
      }
    }
  }
  return copy[index];
}

static uint64_t cpu_100ns(void) {
  FILETIME created, exited, kernel, user;
  if (!GetProcessTimes(GetCurrentProcess(), &created, &exited, &kernel, &user)) return 0;
  ULARGE_INTEGER k, u;
  k.LowPart = kernel.dwLowDateTime; k.HighPart = kernel.dwHighDateTime;
  u.LowPart = user.dwLowDateTime; u.HighPart = user.dwHighDateTime;
  return k.QuadPart + u.QuadPart;
}

static double wall_ms(void) {
  LARGE_INTEGER value, frequency;
  QueryPerformanceCounter(&value);
  QueryPerformanceFrequency(&frequency);
  return (double)value.QuadPart * 1000.0 / (double)frequency.QuadPart;
}

static void sql_ok(sqlite3 *db, const char *sql) {
  char *error = NULL;
  int rc = sqlite3_exec(db, sql, NULL, NULL, &error);
  if (rc != SQLITE_OK) {
    fprintf(stderr, "sqlite exec failed (%d): %s\nSQL: %s\n", rc, error ? error : sqlite3_errmsg(db), sql);
    sqlite3_free(error);
    exit(1);
  }
}

static void bind_ok(sqlite3 *db, int rc) {
  if (rc != SQLITE_OK) {
    fprintf(stderr, "sqlite bind failed (%d): %s\n", rc, sqlite3_errmsg(db));
    exit(1);
  }
}

static double run_once(const char *db_path, double *cpu_out) {
  char sidecar[MAX_PATH];
  for (const char **suffix = (const char *[]){"", "-wal", "-shm", "-journal", NULL}; *suffix; suffix++) {
    snprintf(sidecar, sizeof(sidecar), "%s%s", db_path, *suffix);
    DeleteFileA(sidecar);
  }

  sqlite3 *db = NULL;
  int rc = sqlite3_open_v2(db_path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, NULL);
  if (rc != SQLITE_OK) {
    fprintf(stderr, "sqlite open failed (%d): %s\n", rc, db ? sqlite3_errmsg(db) : "no handle");
    exit(1);
  }
  sql_ok(db, "PRAGMA auto_vacuum=NONE; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA cache_size=-2000; PRAGMA page_size=4096; PRAGMA temp_store=0; PRAGMA mmap_size=0; PRAGMA locking_mode=NORMAL; PRAGMA foreign_keys=ON");
  sql_ok(db,
    "CREATE TABLE t (id INTEGER PRIMARY KEY,path TEXT NOT NULL UNIQUE,filename TEXT NOT NULL,directory TEXT NOT NULL,library_root TEXT NOT NULL,size INTEGER NOT NULL,mtime_ms INTEGER NOT NULL,duration REAL,sample_rate INTEGER,channels INTEGER,bit_depth INTEGER,codec TEXT,favorite INTEGER NOT NULL DEFAULT 0,removed_at INTEGER,last_scanned_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);"
    "CREATE INDEX idx_files_active_filename_id ON t(filename,id) WHERE removed_at IS NULL;"
    "CREATE INDEX idx_files_active_duration ON t(duration,filename,id) WHERE removed_at IS NULL;"
    "CREATE INDEX idx_files_active_root_directory ON t(library_root,directory) WHERE removed_at IS NULL;");

  sqlite3_stmt *stmt = NULL;
  const char *insert_sql = "INSERT INTO t (path,filename,directory,library_root,size,mtime_ms,duration,sample_rate,channels,bit_depth,codec,favorite,removed_at,last_scanned_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)";
  rc = sqlite3_prepare_v2(db, insert_sql, -1, &stmt, NULL);
  if (rc != SQLITE_OK) {
    fprintf(stderr, "sqlite prepare failed (%d): %s\n", rc, sqlite3_errmsg(db));
    exit(1);
  }

  LARGE_INTEGER wall_start, wall_end, frequency;
  QueryPerformanceFrequency(&frequency);
  QueryPerformanceCounter(&wall_start);
  uint64_t cpu_start = cpu_100ns();
  for (int base = 0; base < ROW_COUNT; base += BATCH_SIZE) {
    sql_ok(db, "BEGIN");
    for (int i = base; i < base + BATCH_SIZE; i++) {
      char directory[40], filename[40], path[96];
      snprintf(directory, sizeof(directory), "root/%d", i % 2000);
      snprintf(filename, sizeof(filename), "sfx_%d.wav", i);
      snprintf(path, sizeof(path), "%s/%s", directory, filename);
      int64_t size = 1000 + ((int64_t)i * 13) % 90000;
      int64_t mtime = BASE_TIMESTAMP + (int64_t)(i % 86400) * 1000;
      double duration = (double)((i * 37) % 600) / 10.0;
      static const int rates[3] = {44100, 48000, 96000};
      static const int depths[3] = {16, 24, 32};
      static const char *codecs[3] = {"pcm_s16le", "pcm_s24le", "pcm_s32le"};
      int index3 = i % 3;
      int channels = (i % 2) + 1;
      int favorite = (i % 7) == 0 ? 1 : 0;
      const char *values[] = {path, filename, directory, "root"};
      for (int col = 0; col < 4; col++) bind_ok(db, sqlite3_bind_text(stmt, col + 1, values[col], -1, SQLITE_TRANSIENT));
      bind_ok(db, sqlite3_bind_int64(stmt, 5, size));
      bind_ok(db, sqlite3_bind_int64(stmt, 6, mtime));
      bind_ok(db, sqlite3_bind_double(stmt, 7, duration));
      bind_ok(db, sqlite3_bind_int(stmt, 8, rates[index3]));
      bind_ok(db, sqlite3_bind_int(stmt, 9, channels));
      bind_ok(db, sqlite3_bind_int(stmt, 10, depths[index3]));
      bind_ok(db, sqlite3_bind_text(stmt, 11, codecs[index3], -1, SQLITE_STATIC));
      bind_ok(db, sqlite3_bind_int(stmt, 12, favorite));
      bind_ok(db, sqlite3_bind_null(stmt, 13));
      bind_ok(db, sqlite3_bind_int64(stmt, 14, BASE_TIMESTAMP));
      bind_ok(db, sqlite3_bind_int64(stmt, 15, BASE_TIMESTAMP));
      rc = sqlite3_step(stmt);
      if (rc != SQLITE_DONE) {
        fprintf(stderr, "sqlite step failed (%d): %s\n", rc, sqlite3_errmsg(db));
        exit(1);
      }
      sqlite3_reset(stmt);
      sqlite3_clear_bindings(stmt);
    }
    sql_ok(db, "COMMIT");
  }
  QueryPerformanceCounter(&wall_end);
  uint64_t cpu_end = cpu_100ns();
  *cpu_out = (double)(cpu_end - cpu_start) / 10000.0;
  double elapsed = (double)(wall_end.QuadPart - wall_start.QuadPart) * 1000.0 / (double)frequency.QuadPart;
  sqlite3_finalize(stmt);
  rc = sqlite3_close(db);
  if (rc != SQLITE_OK) {
    fprintf(stderr, "sqlite close failed (%d)\n", rc);
    exit(1);
  }
  return elapsed;
}

static const char *compiler_option(void) {
  for (int i = 0; ; i++) {
    const char *option = sqlite3_compileoption_get(i);
    if (!option) return "unknown";
    if (strncmp(option, "COMPILER=", 9) == 0) return option + 9;
  }
}

int main(int argc, char **argv) {
  if (argc != 3) {
    fprintf(stderr, "usage: sqlite-indexed-file <result.json> <database.sqlite>\n");
    return 2;
  }
  double discard_cpu = 0;
  (void)run_once(argv[2], &discard_cpu);
  double wall[5], cpu[5], non_cpu[5];
  for (int i = 0; i < 5; i++) {
    wall[i] = run_once(argv[2], &cpu[i]);
    non_cpu[i] = wall[i] > cpu[i] ? wall[i] - cpu[i] : 0;
  }
  FILE *out = fopen(argv[1], "wb");
  if (!out) {
    perror("result file");
    return 1;
  }
  fprintf(out, "{\n  \"language\": \"c\",\n  \"sqlite\": \"%s\",\n  \"compiler\": \"%s\",\n  \"mode\": \"indexed_file\",\n  \"warmup\": 1,\n  \"runs\": [\n", sqlite3_libversion(), compiler_option());
  for (int i = 0; i < 5; i++) {
    fprintf(out, "    {\"insertMs\": %.3f, \"insertCpuMs\": %.3f, \"insertNonCpuWallMs\": %.3f}%s\n", wall[i], cpu[i], non_cpu[i], i == 4 ? "" : ",");
  }
  fprintf(out, "  ],\n  \"medianMs\": %.3f,\n  \"p95Ms\": %.3f,\n  \"insertCpuMedianMs\": %.3f,\n  \"insertNonCpuWallMedianMs\": %.3f\n}\n", sorted_value(wall, 5, 2), sorted_value(wall, 5, 4), sorted_value(cpu, 5, 2), sorted_value(non_cpu, 5, 2));
  fclose(out);
  return 0;
}
