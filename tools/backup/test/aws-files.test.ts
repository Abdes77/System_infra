// The files that describe the job and its bucket (nothing in the build runs them), read as text:
// the job's policy has exactly six S3 actions and none that deletes or bypasses; the lifecycle
// rules expire copies by tag after 30 and 93 days and clean up versions and delete markers;
// Object Lock and versioning are on; both schedules are there; long forms only. The Dockerfile
// installs the PostgreSQL 16 client and runs backup:run.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const template = readFileSync('tools/backup/aws/backup.yml', 'utf8');
const dockerfile = readFileSync('tools/backup/Dockerfile', 'utf8');

const SIX = [
  's3:AbortMultipartUpload',
  's3:GetObject',
  's3:ListBucket',
  's3:PutObject',
  's3:PutObjectRetention',
  's3:PutObjectTagging',
];

/** Every value under an `Action:` key, inline or as a list. */
function actions(text: string): string[] {
  const out: string[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:-\s+)?Action:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (m[2].trim()) {
      out.push(m[2].trim().replace(/^['"]|['"]$/g, ''));
      continue;
    }
    for (let j = i + 1; j < lines.length; j++) {
      const item = /^(\s*)-\s+(\S+)\s*$/.exec(lines[j]);
      if (!item || item[1].length < m[1].length) break;
      out.push(item[2].replace(/^['"]|['"]$/g, ''));
    }
  }
  return out;
}

/** The text of each lifecycle rule (from its `- Id:` to the next one). */
function lifecycleRules(text: string): string[] {
  const section = text.slice(text.indexOf('LifecycleConfiguration:'));
  const end = section.search(/\n {2}\w+:\n {4}Type:/);
  const rules = (end > 0 ? section.slice(0, end) : section).split(/\n\s*- Id: /).slice(1);
  return rules;
}

describe('tools/backup/aws/backup.yml', () => {
  it('grants exactly the six S3 actions and no other, none deleting or bypassing, no wildcard', () => {
    const s3Actions = [...template.matchAll(/\bs3:([A-Za-z*]+)/g)].map((m) => m[0]);
    expect([...new Set(s3Actions)].sort()).toEqual(SIX);
    // Not even in a comment.
    expect(template).not.toMatch(/s3:Delete/i);
    expect(template).not.toMatch(/s3:Bypass/i);
    expect(template).not.toMatch(/s3:\*/);
    const all = actions(template);
    expect(all.filter((a) => a.startsWith('s3:')).sort()).toEqual(SIX);
    for (const a of all) expect(a, a).not.toContain('*');
    // The object actions on the bucket's objects, ListBucket on the bucket itself.
    expect(template).toMatch(
      /- s3:AbortMultipartUpload\s+Resource:\s+Fn::Sub: ['"]arn:aws:s3:::\$\{Bucket\}\/\*['"]/,
    );
    expect(template).toMatch(/- s3:ListBucket\s+Resource:\s+Fn::GetAtt:\s+- Bucket\s+- Arn/);
  });

  it('the bucket: Stockholm, versioning, Object Lock, encryption, no public access', () => {
    expect(template).toMatch(/VersioningConfiguration:\s+Status: Enabled/);
    expect(template).toMatch(/ObjectLockEnabled: true/);
    expect(template).toMatch(/ObjectLockConfiguration:\s+ObjectLockEnabled: Enabled/);
    expect(template).toMatch(/BucketEncryption:\s+ServerSideEncryptionConfiguration:/);
    for (const flag of [
      'BlockPublicAcls',
      'BlockPublicPolicy',
      'IgnorePublicAcls',
      'RestrictPublicBuckets',
    ]) {
      expect(template).toMatch(new RegExp(`${flag}: true`));
    }
    expect(template).toMatch(/- Ref: AWS::Region\s+- eu-north-1/);
  });

  it('lifecycle rules: copy=daily after 30 days, copy=monthly after 93, versions and delete markers cleaned', () => {
    expect(template).toMatch(/Key: copy\s+Value: daily\s+ExpirationInDays: 30\b/);
    expect(template).toMatch(/Key: copy\s+Value: monthly\s+ExpirationInDays: 93\b/);
    const rules = lifecycleRules(template);
    expect(rules).toHaveLength(3);
    for (const rule of rules) {
      expect(rule).toMatch(/Status: Enabled/);
      expect(rule).toMatch(/NoncurrentVersionExpiration:\s+NoncurrentDays: \d+/);
    }
    expect(template).toMatch(/ExpiredObjectDeleteMarker: true/);
    // A rule that filters on a tag cannot carry the delete-marker action.
    const markerRule = rules.find((r) => r.includes('ExpiredObjectDeleteMarker'));
    expect(markerRule).not.toMatch(/TagFilters/);
  });

  it('schedules: backup:run every night and backup:verify once a month; secrets as parameters', () => {
    expect(template.match(/Type: AWS::Scheduler::Schedule/g)).toHaveLength(3);
    expect(template).toMatch(
      /ScheduleExpression: ['"]cron\(\d+ \d+ \* \* \? \*\)['"][\s\S]*?"command":\["pnpm","backup:run"\]/,
    );
    expect(template).toMatch(
      /ScheduleExpression: ['"]cron\(\d+ \d+ \d+ \* \? \*\)['"][\s\S]*?"command":\["pnpm","backup:verify"\]/,
    );
    for (const name of [
      'BACKUP_DATABASES',
      'BACKUP_HEARTBEAT_URL',
      'BACKUP_SCRATCH_URL',
      'BACKUP_VERIFY_HEARTBEAT_URL',
    ]) {
      expect(template).toMatch(new RegExp(`- Name: ${name}\\s+ValueFrom:\\s+Ref: \\w+SecretArn`));
    }
    expect(template).not.toMatch(/postgres(ql)?:\/\//);
    expect(template).not.toMatch(/https:\/\/(?!www\.)/);
  });

  it('registry-template: every new secret, right and schedule stands under a condition that is false when its parameter is empty', () => {
    for (const [parameter, condition] of [
      ['PlatformSecretArn', 'HasPlatformSecret'],
      ['DatabaseKeysSecretArn', 'HasDatabaseKeysSecret'],
    ]) {
      // Optional, empty by default, and the condition is "not equal to empty".
      expect(template).toMatch(
        new RegExp(`\n  ${parameter}:\n    Type: String\n    Default: ""\n`),
      );
      expect(template).toMatch(
        new RegExp(
          `\\n  ${condition}:\\s+Fn::Not:\\s+- Fn::Equals:\\s+- Ref: ${parameter}\\s+- ""\\n`,
        ),
      );
      // Every use of the parameter: the condition itself, the right and the container's secret.
      const uses = template.match(new RegExp(`Ref: ${parameter}\\b`, 'g'));
      expect(uses).toHaveLength(3);
      const right = `- Fn::If:\\s+- ${condition}\\s+- Ref: ${parameter}\\s+- Ref: AWS::NoValue`;
      expect(template).toMatch(new RegExp(right));
      const secret =
        `- Fn::If:\\s+- ${condition}\\s+- Name: \\w+\\s+ValueFrom:\\s+Ref: ${parameter}` +
        '\\s+- Ref: AWS::NoValue';
      expect(template).toMatch(new RegExp(secret));
    }
    expect(template).toMatch(/- Name: BACKUP_PLATFORM_URL\s+ValueFrom:\s+Ref: PlatformSecretArn/);
    expect(template).toMatch(
      /- Name: DATABASE_SECRET_KEYS\s+ValueFrom:\s+Ref: DatabaseKeysSecretArn/,
    );
    // The one new resource is the daily schedule, and it exists only with the platform secret.
    const daily = template.slice(
      template.indexOf('  FreshCopiesSchedule:'),
      template.indexOf('\nOutputs:'),
    );
    expect(daily).toMatch(/Type: AWS::Scheduler::Schedule\s+Condition: HasPlatformSecret\n/);
    expect(daily).toMatch(/Name: erp-backup-fresh-daily/);
    expect(daily).toMatch(/cron\(0 12 \* \* \? \*\)/);
    expect(daily).toContain('"command":["pnpm","backup:verify","--registry"]');
    expect(template.match(/^ {4}Condition: /gm)).toHaveLength(1);
  });

  it('uses the long forms only', () => {
    expect(template).not.toMatch(/!Ref|!Sub|!GetAtt/);
    expect(template).not.toMatch(/(^|[\s[,])!\w+/m);
    expect(template).toMatch(/\bRef: /);
    expect(template).toMatch(/\bFn::Sub: /);
  });
});

describe('tools/backup/Dockerfile', () => {
  it('Node 22, the PostgreSQL 16 client, a frozen install and backup:run', () => {
    expect(dockerfile).toMatch(/^FROM node:22\b/m);
    expect(dockerfile).toMatch(/postgresql-client-16\b/);
    expect(dockerfile).toMatch(/pnpm install --frozen-lockfile/);
    expect(dockerfile).toMatch(/^CMD \["pnpm", "backup:run"\]$/m);
  });
});
