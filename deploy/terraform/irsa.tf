data "aws_eks_cluster" "chatapp" {
  name = aws_eks_cluster.chatapp.name
}


data "tls_certificate" "eks" {
  url = data.aws_eks_cluster.chatapp.identity[0].oidc[0].issuer
}

resource "aws_iam_openid_connect_provider" "eks" {
  url             = data.aws_eks_cluster.chatapp.identity[0].oidc[0].issuer
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = [data.tls_certificate.eks.certificates[0].sha1_fingerprint]
}

locals {
  runtime_namespace = "default"
  oidc_issuer       = trimprefix(data.aws_eks_cluster.chatapp.identity[0].oidc[0].issuer, "https://")
  runtime_permissions = {
    gateway-websocket = [{
      Effect   = "Allow"
      Action   = ["sqs:SendMessage"]
      Resource = aws_sqs_queue.message_queue.arn
    }]
    chat-message-service = [
      {
        Effect   = "Allow"
        Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage"]
        Resource = aws_sqs_queue.message_queue.arn
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:PutItem", "dynamodb:Scan"]
        Resource = aws_dynamodb_table.chat_messages.arn
      },
    ]
  }
}

resource "aws_iam_role" "runtime" {
  for_each = local.runtime_permissions
  name     = "${var.project_prefix}-${each.key}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17",
    Statement = [{
      Effect = "Allow",
      Principal = {
        Federated = aws_iam_openid_connect_provider.eks.arn
      },
      Action = "sts:AssumeRoleWithWebIdentity",
      Condition = {
        StringEquals = {
          "${local.oidc_issuer}:aud" = "sts.amazonaws.com"
          "${local.oidc_issuer}:sub" = "system:serviceaccount:${local.runtime_namespace}:${each.key}"
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "runtime" {
  for_each = local.runtime_permissions
  name     = "chatapp-runtime"
  role     = aws_iam_role.runtime[each.key].name
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = each.value
  })
}

resource "kubernetes_service_account_v1" "runtime" {
  for_each = local.runtime_permissions

  metadata {
    name      = each.key
    namespace = local.runtime_namespace
    annotations = {
      "eks.amazonaws.com/role-arn" = aws_iam_role.runtime[each.key].arn
    }
  }

  depends_on = [aws_iam_role_policy.runtime]
}

