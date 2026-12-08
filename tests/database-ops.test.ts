import { beforeEach, describe, expect, it, vi } from "vitest";

// The raw-connection operations of the API routes, against a stand-in connection: what is asked of the database,
// and that its failure is not swallowed here (the routes decide what a failure answers).

const conn = vi.hoisted(() => ({
  get: vi.fn(),
  prepare: vi.fn(),
  backup: vi.fn(),
}));
// closeDb: the shared test setup closes the database after the file through this module
vi.mock("@/db/client", () => ({ getSqlite: () => ({ prepare: conn.prepare, backup: conn.backup }), closeDb: () => undefined }));

import { backupDatabaseTo, pingDatabase } from "@/server/database-ops";

beforeEach(() => {
  conn.get.mockReset();
  conn.prepare.mockReset().mockReturnValue({ get: conn.get });
  conn.backup.mockReset();
});

describe("pingDatabase", () => {
  it("runs exactly SELECT 1 and returns nothing", () => {
    conn.get.mockReturnValue({ 1: 1 });
    expect(pingDatabase()).toBeUndefined();
    expect(conn.prepare).toHaveBeenCalledTimes(1);
    expect(conn.prepare).toHaveBeenCalledWith("SELECT 1");
    expect(conn.get).toHaveBeenCalledTimes(1);
  });

  it("lets a failing database throw, whether it fails at prepare or at run", () => {
    conn.prepare.mockImplementation(() => {
      throw new Error("closed");
    });
    expect(() => pingDatabase()).toThrow("closed");
    conn.prepare.mockReturnValue({ get: conn.get });
    conn.get.mockImplementation(() => {
      throw new Error("locked");
    });
    expect(() => pingDatabase()).toThrow("locked");
  });
});

describe("backupDatabaseTo", () => {
  it("hands the destination to the online backup and returns its promise", async () => {
    conn.backup.mockResolvedValue({ totalPages: 1 });
    await expect(backupDatabaseTo("/tmp/x/backup.db")).resolves.toEqual({ totalPages: 1 });
    expect(conn.backup).toHaveBeenCalledTimes(1);
    expect(conn.backup).toHaveBeenCalledWith("/tmp/x/backup.db");
  });

  it("a failing backup rejects, it is not swallowed", async () => {
    conn.backup.mockRejectedValue(new Error("disk full"));
    await expect(backupDatabaseTo("/tmp/x/backup.db")).rejects.toThrow("disk full");
  });
});
