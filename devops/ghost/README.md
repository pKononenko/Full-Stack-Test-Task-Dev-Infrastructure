# Ghost on EC2

## Prerequisites

- Windows with PowerShell 7.2+, AWS CLI v2, Windows OpenSSH, and the Session Manager plugin on PATH. Configure an AWS CLI profile and use the same profile and Region throughout. Omit `-Profile` from the deploy command to use the CLI's default credential resolution. [Session Manager plugin setup](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html)
- An existing VPC and public IPv4 subnet in that Region. The subnet needs a route to an internet gateway, DNS resolution, and network ACLs that allow the allowed web traffic and outbound access to package repositories, Docker Hub, CloudFormation, and Systems Manager endpoints. Supply your current public IPv4 address as a `/32` so only you can reach the setup page.
- An existing EC2 key pair in the same Region and its matching local private key. Alternatively, generate a key with `ssh-keygen -t ed25519 -f "$HOME/.ssh/ghost-assessment"` and import **only** the `.pub` file into EC2 as an EC2 key pair. Keep the private key in your user directory with permissions limited to you. The script reads its path to print the SSH command; it never uploads the file. [EC2 key pair setup](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-key-pairs.html)
- The deployer needs CloudFormation create, describe stacks/events/resources, and delete permissions. Without a CloudFormation execution role, the deployer also needs the underlying EC2 permissions to describe the VPC, subnet, key pair, AMI and instances, launch/terminate/tag the instance and its storage, manage the stack security group and Elastic IP, and manage the stack IAM role and instance profile, including attaching the managed policy and passing the role to EC2. Allow `ssm:GetParameters` for the public AL2023 AMI parameter and `ssm:DescribeInstanceInformation` for the readiness check. For diagnostics, allow `ec2:GetConsoleOutput`. For SSH, allow `ssm:StartSession` on the instance and AWS-provided `AWS-StartSSHSession` document, plus `ssmmessages:OpenDataChannel` and `ssm:TerminateSession` for the operator's sessions. The instance role uses `AmazonSSMManagedInstanceCore`. [AWS Session Manager SSH permissions](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-getting-started-enable-ssh-connections.html)

## Deploy

From the repo root, replace the sample values and run this one command in PowerShell. This command provisions billable resources.

```powershell
pwsh -NoProfile -File .\devops\ghost\deploy.ps1 -StackName ghost-assessment -Region us-east-1 -Profile assessment -VpcId vpc-0123456789abcdef0 -SubnetId subnet-0123456789abcdef0 -KeyName ghost-assessment -WebCidr 198.51.100.24/32 -SshPrivateKey "$HOME/.ssh/ghost-assessment"
```

Wait for the script to print the Ghost URL, instance ID, security group ID, and complete SSH command. Visit the URL, or use `/ghost/` for setup. This demo serves HTTP over the restricted CIDR. Use HTTPS before exposing the blog broadly or submitting production credentials.

The stack creates one AL2023 `t3.small`, a 20 GiB encrypted gp3 root volume, an Elastic IP, an HTTP security group, and an IAM role/profile. Ghost 6 uses MySQL 8.0. Both containers store data in Docker volumes on the EBS disk. Reboots and identical deploy commands preserve the data. The script reuses the stack in the same account and Region, and rejects changed inputs. Instance replacement or stack deletion removes the disk, so export content and back up the database before either. Bootstrap generates database passwords on the instance in root-only files. [Ghost hosting requirements](https://docs.ghost.org/hosting/)

Estimated on-demand cost in `us-east-1` is about **US$20.50/month** for 730 hours, including EC2 (~$15.25), gp3 (~$1.60), and IPv4 (~$3.65). Data transfer, surplus CPU credits, and optional logging can add charges. Charges continue while failed resources remain. [EC2 T3](https://aws.amazon.com/ec2/instance-types/t3/) · [EBS](https://aws.amazon.com/ebs/pricing/) · [Public IPv4](https://aws.amazon.com/vpc/pricing/)

## Verify access

Set the variables below from the script's output. Use your chosen Region and profile.

```powershell
$region = 'us-east-1'
$profile = 'assessment'
$stack = 'ghost-assessment'
$group = 'sg-REPLACE'
$instance = 'i-REPLACE'
$url = 'http://REPLACE/'

aws ec2 describe-security-groups --group-ids $group --region $region --profile $profile --query 'SecurityGroups[0].IpPermissions'
Test-NetConnection -ComputerName ([uri]$url).Host -Port 22 -InformationLevel Quiet
aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$instance" --region $region --profile $profile --query 'InstanceInformationList[0].PingStatus'
```

Expect one inbound rule for TCP 80 from your CIDR, `False` for direct TCP 22, and `Online` for Systems Manager. Paste the SSH command printed by the deploy script, using the EC2 instance ID as the host. OpenSSH invokes the Session Manager plugin through `AWS-StartSSHSession`. Compare the host key fingerprint with the EC2 boot log before accepting it, then run `hostname` and `sudo docker ps` on the instance.

To check persistence, create a draft with an uploaded image in Ghost, reboot the instance, then rerun the deploy command and verify that both are present.

On a bootstrap failure, check the CloudFormation **Host** event and the EC2 system log. If the deploy script did not print the instance ID, find the physical ID of **Host** in the stack's Resources tab. If SSM is online, read `sudo tail -n 100 /var/log/cloud-init-output.log` over the tunnel and check the container status with `sudo docker ps -a`. Failed stacks are kept for diagnosis.

## Teardown

These commands delete the instance, data disk, Elastic IP, and the stack's other resources. The existing VPC, subnet, and SSH key pair are outside the stack.

```powershell
aws cloudformation delete-stack --stack-name $stack --region $region --profile $profile
aws cloudformation wait stack-delete-complete --stack-name $stack --region $region --profile $profile
```
