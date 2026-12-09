#Requires -Version 7.2
[CmdletBinding()]
param(
    [ValidatePattern('^[A-Za-z][A-Za-z0-9-]{0,127}$')]
    [string]$StackName = 'ghost-assessment',
    [ValidatePattern('^[a-z]{2}(-[a-z0-9]+)+-[0-9]+$')]
    [string]$Region = 'us-east-1',
    [ValidatePattern('^[A-Za-z0-9_.@-]+$')]
    [string]$Profile,
    [Parameter(Mandatory)][ValidatePattern('^vpc-[0-9a-f]+$')]
    [string]$VpcId,
    [Parameter(Mandatory)][ValidatePattern('^subnet-[0-9a-f]+$')]
    [string]$SubnetId,
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9_.-]+$')]
    [string]$KeyName,
    [Parameter(Mandatory)][ValidatePattern('^(\d{1,3}\.){3}\d{1,3}/(\d|[12]\d|3[0-2])$')]
    [string]$WebCidr,
    [Parameter(Mandatory)]
    [string]$SshPrivateKey
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$webAddress = $null
if (-not [Net.IPAddress]::TryParse(($WebCidr -split '/')[0], [ref]$webAddress)) {
    throw 'Set -WebCidr to a valid IPv4 CIDR such as your public IPv4 address with /32.'
}

foreach ($program in @('aws.exe', 'ssh.exe', 'session-manager-plugin.exe')) {
    if (-not (Get-Command $program -ErrorAction SilentlyContinue)) {
        throw "Required program is missing from PATH: $program"
    }
}
if (-not (Test-Path -LiteralPath $SshPrivateKey -PathType Leaf)) {
    throw 'Set -SshPrivateKey to the existing local private key for the EC2 key pair.'
}
$keyPath = (Resolve-Path -LiteralPath $SshPrivateKey).Path
$awsOptions = @('--region', $Region, '--no-cli-pager', '--output', 'json')
$proxy = "aws.exe --region $Region"
if ($Profile) {
    $awsOptions += @('--profile', $Profile)
    $proxy += " --profile $Profile"
}
$proxy += ' ssm start-session --target %h --document-name AWS-StartSSHSession --parameters portNumber=%p'

function Invoke-Aws {
    param([string[]]$Arguments)
    $result = & aws.exe @awsOptions @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "AWS CLI failed ($LASTEXITCODE): $($Arguments[0]) $($Arguments[1])"
    }
    $result
}

$parameters = [ordered]@{ VpcId = $VpcId; SubnetId = $SubnetId; KeyName = $KeyName; WebCidr = $WebCidr }
$description = & aws.exe @awsOptions cloudformation describe-stacks --stack-name $StackName 2>&1
if ($LASTEXITCODE -ne 0) {
    if (($description -join "`n") -notmatch 'ValidationError.*Stack with id .* does not exist') {
        throw ($description -join "`n")
    }
    $template = Join-Path $PSScriptRoot 'ghost.yml'
    $create = @('cloudformation', 'create-stack', '--stack-name', $StackName,
        '--template-body', "file://$template", '--capabilities', 'CAPABILITY_IAM',
        '--on-failure', 'DO_NOTHING', '--parameters')
    foreach ($name in $parameters.Keys) {
        $create += "ParameterKey=$name,ParameterValue=$($parameters[$name])"
    }
    Write-Host "Creating stack $StackName in $Region."
    Invoke-Aws $create | Out-Null
} else {
    $existing = ($description -join "`n" | ConvertFrom-Json).Stacks[0]
    $actual = @{}
    foreach ($parameter in $existing.Parameters) { $actual[$parameter.ParameterKey] = $parameter.ParameterValue }
    foreach ($name in $parameters.Keys) {
        if ($actual[$name] -cne $parameters[$name]) {
            throw "Stack $StackName already exists with different $name. Use its original inputs or a new stack name."
        }
    }
    Write-Host "Reusing stack $StackName in $Region."
}

try {
    Invoke-Aws @('cloudformation', 'wait', 'stack-create-complete', '--stack-name', $StackName)
} catch {
    Write-Warning 'Stack creation failed or timed out. Recent CloudFormation events follow.'
    Invoke-Aws @('cloudformation', 'describe-stack-events', '--stack-name', $StackName,
        '--query', 'StackEvents[:12].[LogicalResourceId,ResourceStatus,ResourceStatusReason]') | Out-Host
    throw 'Check the Host event and its EC2 system log for the cloud-init failure. Failed resources may still incur charges.'
}

$stack = (Invoke-Aws @('cloudformation', 'describe-stacks', '--stack-name', $StackName) |
    ConvertFrom-Json).Stacks[0]
$outputs = @{}
foreach ($output in $stack.Outputs) { $outputs[$output.OutputKey] = $output.OutputValue }
$url = $outputs.GhostUrl
$instanceId = $outputs.InstanceId
if (-not $url -or -not $instanceId -or -not $outputs.SecurityGroupId) {
    throw "Stack $StackName is missing the Ghost URL, instance ID, or security group output."
}
$deadline = (Get-Date).AddMinutes(5)
do {
    try {
        $http = (Invoke-WebRequest -Uri $url -TimeoutSec 10 -MaximumRedirection 0 -SkipHttpErrorCheck).StatusCode
    } catch { $http = 'unreachable' }
    $ping = Invoke-Aws @('ssm', 'describe-instance-information', '--filters',
        "Key=InstanceIds,Values=$instanceId", '--query', 'InstanceInformationList[0].PingStatus') |
        ConvertFrom-Json
    if ($http -eq 200 -and $ping -eq 'Online') {
        Write-Output "Ghost: $url"
        Write-Output "Instance: $instanceId"
        Write-Output "Security group: $($outputs.SecurityGroupId)"
        $quotedKey = $keyPath.Replace("'", "''")
        Write-Output "ssh -i '$quotedKey' -o 'IdentitiesOnly=yes' -o 'ProxyCommand=$proxy' ec2-user@$instanceId"
        return
    }
    Start-Sleep -Seconds 5
} while ((Get-Date) -lt $deadline)

throw "Ghost or Session Manager is not ready for $instanceId (HTTP $http, SSM '$ping'). Check WebCidr, subnet routing and the EC2 system log."
